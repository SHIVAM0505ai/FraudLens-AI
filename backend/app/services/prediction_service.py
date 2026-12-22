import json
import logging
import math
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import shap

from backend.app.schemas.transaction import TransactionRequest


logger = logging.getLogger(__name__)

PROJECT_ROOT = Path(__file__).resolve().parents[3]

ARTIFACT_DIR = (
    PROJECT_ROOT
    / "artifacts"
    / "FraudLens_AI_Final_Package"
)

MODEL_PATH = ARTIFACT_DIR / "models" / "random_forest.joblib"
METADATA_PATH = ARTIFACT_DIR / "reports" / "model_metadata.json"

EXPLANATION_TOLERANCE = 0.001
MAX_EXPLANATION_FACTORS = 5


@lru_cache(maxsize=1)
def load_model_artifacts():

    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"Model not found: {MODEL_PATH}")

    if not METADATA_PATH.exists():
        raise FileNotFoundError(f"Metadata not found: {METADATA_PATH}")

    with open(METADATA_PATH, "r", encoding="utf-8") as file:
        metadata = json.load(file)

    model = joblib.load(MODEL_PATH)

    features = metadata["features"]
    threshold = float(metadata["threshold"])

    if len(features) != 8:
        raise RuntimeError("Unexpected feature count.")

    if model.n_features_in_ != len(features):
        raise RuntimeError("Model feature count mismatch.")

    if not 0 <= threshold <= 1:
        raise RuntimeError("Invalid model threshold.")

    if list(model.classes_).count(1) != 1:
        raise RuntimeError("Fraud class 1 is missing from model.")

    return model, metadata


@lru_cache(maxsize=1)
def load_shap_explainer():
    model, _ = load_model_artifacts()
    classifier = model.named_steps["classifier"]

    return shap.TreeExplainer(
        classifier,
        feature_perturbation="tree_path_dependent",
        model_output="raw"
    )


def prepare_transaction_features(
    transaction: TransactionRequest,
    feature_names: list[str]
):
    amount = transaction.amount
    old_balance_orig = transaction.old_balance_orig
    old_balance_dest = transaction.old_balance_dest

    feature_values = {
        "step": transaction.step,
        "amount": amount,
        "oldbalanceOrg": old_balance_orig,
        "oldbalanceDest": old_balance_dest,
        "origin_insufficient_balance": int(
            amount > old_balance_orig
        ),
        "destination_initial_zero": int(
            old_balance_dest == 0
        ),
        "log_amount": math.log1p(amount),
        "type": transaction.transaction_type
    }

    missing = set(feature_names) - set(feature_values)

    if missing:
        raise RuntimeError(
            f"Missing features: {sorted(missing)}"
        )

    ordered_values = {
        name: feature_values[name]
        for name in feature_names
    }

    return pd.DataFrame(
        [ordered_values],
        columns=feature_names
    )


def _describe_feature(feature_name: str, features: pd.DataFrame):
    values = features.iloc[0]

    descriptions = {
        "numeric__step": (
            "Transaction timing value used by the model."
        ),
        "numeric__amount": (
            f"Transaction amount: {values['amount']:,.2f}."
        ),
        "numeric__oldbalanceOrg": (
            f"Sender's previous balance: "
            f"{values['oldbalanceOrg']:,.2f}."
        ),
        "numeric__oldbalanceDest": (
            f"Receiver's previous balance: "
            f"{values['oldbalanceDest']:,.2f}."
        ),
        "numeric__origin_insufficient_balance": (
            "The requested amount exceeds the sender's previous balance."
            if values["origin_insufficient_balance"] == 1
            else "The requested amount does not exceed the sender's previous balance."
        ),
        "numeric__destination_initial_zero": (
            "The receiver's previous balance was zero."
            if values["destination_initial_zero"] == 1
            else "The receiver had a non-zero previous balance."
        ),
        "numeric__log_amount": (
            "Log-scaled transaction amount used by the model."
        ),
    }

    if feature_name.startswith("categorical__type_"):
        transaction_type = feature_name.split(
            "categorical__type_", 1
        )[1]

        return (
            f"The transaction category is {transaction_type}."
        )

    return descriptions.get(
        feature_name,
        "This feature contributed to the model's assessment."
    )


def _friendly_feature_name(feature_name: str):
    labels = {
        "numeric__step": "Transaction timing",
        "numeric__amount": "Transaction amount",
        "numeric__oldbalanceOrg": "Sender's previous balance",
        "numeric__oldbalanceDest": "Receiver's previous balance",
        "numeric__origin_insufficient_balance": "Sender balance check",
        "numeric__destination_initial_zero": "Receiver initial balance",
        "numeric__log_amount": "Transaction amount scale",
    }

    if feature_name.startswith("categorical__type_"):
        transaction_type = feature_name.split(
            "categorical__type_", 1
        )[1]

        return f"Transaction type: {transaction_type}"

    return labels.get(feature_name, feature_name)


def _extract_fraud_class_values(shap_output, fraud_index: int):
    if isinstance(shap_output, list):
        values = np.asarray(shap_output[fraud_index])
        return values[0]

    values = np.asarray(shap_output)

    if values.ndim == 3:
        return values[0, :, fraud_index]

    if values.ndim == 2:
        return values[0]

    raise ValueError("Unsupported SHAP output shape.")


def _extract_base_value(expected_value, fraud_index: int):
    values = np.asarray(expected_value).reshape(-1)

    if values.size == 1:
        return float(values[0])

    return float(values[fraud_index])


def explain_transaction(
    model,
    features: pd.DataFrame,
    transformed_features,
    fraud_score: float,
):
    try:
        preprocessor = model.named_steps["preprocessor"]
        classifier = model.named_steps["classifier"]

        explainer = load_shap_explainer()
        shap_output = explainer.shap_values(transformed_features)

        fraud_index = list(classifier.classes_).index(1)

        contributions = np.asarray(
            _extract_fraud_class_values(
                shap_output,
                fraud_index
            ),
            dtype=float
        )

        base_value = _extract_base_value(
            explainer.expected_value,
            fraud_index
        )

        feature_names = list(preprocessor.get_feature_names_out())

        if len(feature_names) != len(contributions):
            raise ValueError("SHAP feature count mismatch.")

        reconstructed_score = float(
            base_value + contributions.sum()
        )

        difference = abs(reconstructed_score - fraud_score)

        if (
            not np.all(np.isfinite(contributions))
            or not math.isfinite(base_value)
            or difference > EXPLANATION_TOLERANCE
        ):
            raise ValueError(
                "SHAP contributions did not reconcile with the model score."
            )

        factors = []

        for name, contribution in zip(
            feature_names,
            contributions
        ):
            contribution = float(contribution)

            if abs(contribution) < 1e-10:
                continue

            factors.append({
                "feature": name,
                "label": _friendly_feature_name(name),
                "contribution_percent": round(
                    contribution * 100,
                    4
                ),
                "description": _describe_feature(
                    name,
                    features
                )
            })

        positive_factors = sorted(
            [
                factor for factor in factors
                if factor["contribution_percent"] > 0
            ],
            key=lambda factor: factor["contribution_percent"],
            reverse=True
        )[:MAX_EXPLANATION_FACTORS]

        negative_factors = sorted(
            [
                factor for factor in factors
                if factor["contribution_percent"] < 0
            ],
            key=lambda factor: factor["contribution_percent"]
        )[:MAX_EXPLANATION_FACTORS]

        return {
            "status": "available",
            "method": "SHAP TreeExplainer",
            "base_value_percent": round(base_value * 100, 4),
            "reconstructed_score_percent": round(
                reconstructed_score * 100,
                4
            ),
            "positive_factors": positive_factors,
            "negative_factors": negative_factors,
            "note": (
                "Contributions show how model features influenced this "
                "individual model score. They do not establish causation "
                "or confirm fraudulent activity."
            )
        }

    except Exception:
        logger.exception(
            "SHAP explanation could not be generated."
        )

        return {
            "status": "unavailable",
            "method": "SHAP TreeExplainer",
            "positive_factors": [],
            "negative_factors": [],
            "note": (
                "The prediction was completed, but its explanation "
                "could not be generated."
            )
        }


def predict_transaction(transaction: TransactionRequest):

    model, metadata = load_model_artifacts()

    features = prepare_transaction_features(
        transaction,
        metadata["features"]
    )

    scores = model.predict_proba(features)

    fraud_index = list(model.classes_).index(1)
    fraud_score = float(scores[0, fraud_index])

    threshold = float(metadata["threshold"])
    flagged = fraud_score >= threshold

    preprocessor = model.named_steps["preprocessor"]
    transformed_features = preprocessor.transform(features)

    explanation = explain_transaction(
        model,
        features,
        transformed_features,
        fraud_score
    )

    return {
        "prediction": int(flagged),
        "decision": (
            "FLAGGED_FOR_REVIEW"
            if flagged
            else "NOT_FLAGGED"
        ),
        "fraud_score": round(fraud_score, 6),
        "risk_score_percent": round(fraud_score * 100, 2),
        "decision_threshold": threshold,
        "model": metadata["best_model"],
        "experiment": metadata["experiment"],
        "dataset": metadata["dataset"],
        "score_interpretation": (
            "Model score, not a calibrated real-world fraud probability."
        ),
        "explanation": explanation
    }
