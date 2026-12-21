import json
import math
from functools import lru_cache
from pathlib import Path

import joblib
import pandas as pd

from backend.app.schemas.transaction import TransactionRequest


PROJECT_ROOT = Path(__file__).resolve().parents[3]

ARTIFACT_DIR = (
    PROJECT_ROOT
    / "artifacts"
    / "FraudLens_AI_Final_Package"
)

MODEL_PATH = ARTIFACT_DIR / "models" / "random_forest.joblib"
METADATA_PATH = ARTIFACT_DIR / "reports" / "model_metadata.json"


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
        )
    }
