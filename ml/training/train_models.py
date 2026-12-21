
from pathlib import Path
import gc
import json
import warnings

import joblib
import numpy as np
import pandas as pd

from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import OneHotEncoder, StandardScaler
from sklearn.pipeline import Pipeline

from sklearn.linear_model import LogisticRegression
from sklearn.ensemble import RandomForestClassifier

from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    confusion_matrix,
    f1_score,
    precision_recall_curve,
    precision_score,
    recall_score,
    roc_auc_score,
)

from xgboost import XGBClassifier


# ============================================================
# FRAUDLENS AI - MODEL TRAINING PIPELINE
# ============================================================

warnings.filterwarnings("ignore", category=FutureWarning)

PROJECT_ROOT = Path(__file__).resolve().parents[2]

DATA_PATH = (
    PROJECT_ROOT
    / "ml"
    / "data"
    / "processed"
    / "paysim_features.csv"
)

MODEL_DIR = PROJECT_ROOT / "models" / "trained"
EVALUATION_DIR = PROJECT_ROOT / "ml" / "evaluation"

MODEL_DIR.mkdir(parents=True, exist_ok=True)
EVALUATION_DIR.mkdir(parents=True, exist_ok=True)


# ============================================================
# CONFIGURATION
# ============================================================

RANDOM_STATE = 42

CHUNK_SIZE = 25_000

TRAIN_END_STEP = 350
VALIDATION_END_STEP = 500

NEGATIVE_SAMPLE_RATIO = 20
NEGATIVE_SAMPLE_FRACTION = 0.03

NUMERIC_FEATURES = [
    "step",
    "amount",
    "oldbalanceOrg",
    "newbalanceOrig",
    "oldbalanceDest",
    "newbalanceDest",
    "origin_balance_error",
    "destination_balance_error",
    "origin_balance_emptied",
    "origin_insufficient_balance",
    "destination_initial_zero",
    "log_amount",
]

CATEGORICAL_FEATURES = [
    "type",
]

FEATURE_COLUMNS = (
    NUMERIC_FEATURES + CATEGORICAL_FEATURES
)

TARGET = "isFraud"

REQUIRED_COLUMNS = FEATURE_COLUMNS + [TARGET]


# ============================================================
# MODEL CONFIGURATIONS
# ============================================================

MODEL_NAMES = [
    "Logistic Regression",
    "Random Forest",
    "XGBoost",
]


# ============================================================
# 1. CHECK INPUT DATASET
# ============================================================

def check_dataset():

    print("\n[1/7] Checking processed dataset...")

    if not DATA_PATH.exists():
        raise FileNotFoundError(
            f"Processed dataset not found: {DATA_PATH}"
        )

    print(f"Dataset: {DATA_PATH}")

    print(
        f"File size: "
        f"{DATA_PATH.stat().st_size / (1024 ** 2):.2f} MB"
    )


# ============================================================
# 2. LOAD MEMORY-EFFICIENT TRAINING SAMPLE
# ============================================================

def load_training_sample():

    print("\n[2/7] Preparing training sample...")

    dtype_map = {
        "step": "int32",
        "type": "string",
        "amount": "float32",
        "oldbalanceOrg": "float32",
        "newbalanceOrig": "float32",
        "oldbalanceDest": "float32",
        "newbalanceDest": "float32",
        "origin_balance_error": "float32",
        "destination_balance_error": "float32",
        "origin_balance_emptied": "int8",
        "origin_insufficient_balance": "int8",
        "destination_initial_zero": "int8",
        "log_amount": "float32",
        "isFraud": "int8",
    }

    sampled_parts = []

    chunk_number = 0
    total_fraud = 0
    sampled_legitimate = 0

    for chunk in pd.read_csv(
        DATA_PATH,
        usecols=REQUIRED_COLUMNS,
        dtype=dtype_map,
        chunksize=CHUNK_SIZE,
    ):

        chunk_number += 1

        # Only training period is used here.
        train_chunk = chunk[
            chunk["step"] <= TRAIN_END_STEP
        ]

        if train_chunk.empty:
            del chunk
            continue

        fraud_rows = train_chunk[
            train_chunk[TARGET] == 1
        ]

        legitimate_rows = train_chunk[
            train_chunk[TARGET] == 0
        ]

        # Keep every fraud transaction.
        if not fraud_rows.empty:

            sampled_parts.append(fraud_rows.copy())

            total_fraud += len(fraud_rows)

        # Randomly sample legitimate transactions.
        if not legitimate_rows.empty:

            negative_sample = legitimate_rows.sample(
                frac=NEGATIVE_SAMPLE_FRACTION,
                random_state=RANDOM_STATE + chunk_number,
            )

            if not negative_sample.empty:

                sampled_parts.append(
                    negative_sample.copy()
                )

                sampled_legitimate += len(negative_sample)

        del chunk
        del train_chunk
        del fraud_rows
        del legitimate_rows

        if chunk_number % 25 == 0:

            print(
                f"Processed chunks: {chunk_number} | "
                f"Fraud retained: {total_fraud:,} | "
                f"Legitimate sampled: {sampled_legitimate:,}"
            )

    if not sampled_parts:

        raise ValueError(
            "No training records were collected."
        )

    sampled_df = pd.concat(
        sampled_parts,
        ignore_index=True,
    )

    del sampled_parts
    gc.collect()

    # Confirm all fraud records were retained.
    actual_fraud = int(
        sampled_df[TARGET].sum()
    )

    if actual_fraud != total_fraud:

        raise RuntimeError(
            "Fraud records were unexpectedly lost."
        )

    # Limit legitimate records to the configured ratio.
    max_legitimate = (
        actual_fraud * NEGATIVE_SAMPLE_RATIO
    )

    fraud_df = sampled_df[
        sampled_df[TARGET] == 1
    ]

    legitimate_df = sampled_df[
        sampled_df[TARGET] == 0
    ]

    if len(legitimate_df) > max_legitimate:

        legitimate_df = legitimate_df.sample(
            n=max_legitimate,
            random_state=RANDOM_STATE,
        )

    final_df = pd.concat(
        [fraud_df, legitimate_df],
        ignore_index=True,
    )

    # Shuffle training records.
    final_df = final_df.sample(
        frac=1,
        random_state=RANDOM_STATE,
    ).reset_index(drop=True)

    del sampled_df
    del fraud_df
    del legitimate_df
    gc.collect()

    X_train = final_df[FEATURE_COLUMNS].copy()

    X_train["type"] = X_train["type"].astype(str)

    y_train = final_df[TARGET].to_numpy(
        dtype=np.int8
    )

    fraud_count = int(y_train.sum())

    legitimate_count = int(
        len(y_train) - fraud_count
    )

    print("\nTraining sample prepared.")

    print("Training transactions:", f"{len(y_train):,}")
    print("Fraud transactions:", f"{fraud_count:,}")
    print("Legitimate transactions:", f"{legitimate_count:,}")

    print(
        "Legitimate-to-fraud ratio:",
        f"{legitimate_count / fraud_count:.2f}:1"
    )

    # Save sampling audit information.
    audit = {
        "training_end_step": TRAIN_END_STEP,
        "random_state": RANDOM_STATE,
        "negative_sample_ratio": NEGATIVE_SAMPLE_RATIO,
        "training_rows": int(len(y_train)),
        "fraud_rows": fraud_count,
        "legitimate_rows": legitimate_count,
        "fraud_rows_retained": True,
    }

    with open(
        EVALUATION_DIR / "training_sample_audit.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(audit, file, indent=4)

    del final_df
    gc.collect()

    return X_train, y_train


# ============================================================
# 3. CREATE PREPROCESSING PIPELINE
# ============================================================

def create_preprocessor(scale_numeric=True):

    if scale_numeric:

        numeric_transformer = StandardScaler(
            with_mean=False
        )

    else:

        numeric_transformer = "passthrough"

    preprocessor = ColumnTransformer(
        transformers=[
            (
                "numeric",
                numeric_transformer,
                NUMERIC_FEATURES,
            ),
            (
                "categorical",
                OneHotEncoder(
                    handle_unknown="ignore",
                    sparse_output=True,
                    dtype=np.float32,
                ),
                CATEGORICAL_FEATURES,
            ),
        ],
        remainder="drop",
        sparse_threshold=1.0,
    )

    return preprocessor


# ============================================================
# 4. BUILD MODELS
# ============================================================

def build_models():

    models = {}

    # Logistic Regression
    models["Logistic Regression"] = Pipeline(
        steps=[
            (
                "preprocessor",
                create_preprocessor(
                    scale_numeric=True
                ),
            ),
            (
                "classifier",
                LogisticRegression(
                    C=1.0,
                    solver="saga",
                    max_iter=150,
                    tol=1e-3,
                    random_state=RANDOM_STATE,
                    n_jobs=2,
                ),
            ),
        ]
    )

    # Random Forest
    models["Random Forest"] = Pipeline(
        steps=[
            (
                "preprocessor",
                create_preprocessor(
                    scale_numeric=False
                ),
            ),
            (
                "classifier",
                RandomForestClassifier(
                    n_estimators=80,
                    max_depth=12,
                    min_samples_leaf=10,
                    max_features="sqrt",
                    n_jobs=2,
                    random_state=RANDOM_STATE,
                    class_weight=None,
                ),
            ),
        ]
    )

    # XGBoost
    models["XGBoost"] = Pipeline(
        steps=[
            (
                "preprocessor",
                create_preprocessor(
                    scale_numeric=False
                ),
            ),
            (
                "classifier",
                XGBClassifier(
                    objective="binary:logistic",
                    n_estimators=120,
                    max_depth=4,
                    learning_rate=0.05,
                    subsample=0.8,
                    colsample_bytree=0.8,
                    min_child_weight=5,
                    reg_lambda=5,
                    max_bin=128,
                    scale_pos_weight=20,
                    tree_method="hist",
                    device="cpu",
                    eval_metric="aucpr",
                    n_jobs=2,
                    random_state=RANDOM_STATE,
                    verbosity=0,
                ),
            ),
        ]
    )

    return models


# ============================================================
# 5. VALIDATION IN CHUNKS
# ============================================================

def get_validation_predictions(model):

    print("\nEvaluating on complete validation data...")

    dtype_map = {
        "step": "int32",
        "type": "string",
        "amount": "float32",
        "oldbalanceOrg": "float32",
        "newbalanceOrig": "float32",
        "oldbalanceDest": "float32",
        "newbalanceDest": "float32",
        "origin_balance_error": "float32",
        "destination_balance_error": "float32",
        "origin_balance_emptied": "int8",
        "origin_insufficient_balance": "int8",
        "destination_initial_zero": "int8",
        "log_amount": "float32",
        "isFraud": "int8",
    }

    y_parts = []
    probability_parts = []

    validation_rows = 0

    for chunk in pd.read_csv(
        DATA_PATH,
        usecols=REQUIRED_COLUMNS,
        dtype=dtype_map,
        chunksize=CHUNK_SIZE,
    ):

        validation_chunk = chunk[
            (chunk["step"] > TRAIN_END_STEP)
            & (chunk["step"] <= VALIDATION_END_STEP)
        ]

        if validation_chunk.empty:
            del chunk
            continue

        X_val = validation_chunk[
            FEATURE_COLUMNS
        ].copy()

        X_val["type"] = X_val["type"].astype(str)

        y_val = validation_chunk[TARGET].to_numpy(
            dtype=np.int8
        )

        probabilities = model.predict_proba(
            X_val
        )[:, 1]

        y_parts.append(y_val)

        probability_parts.append(
            probabilities.astype(np.float32)
        )

        validation_rows += len(validation_chunk)

        del chunk
        del validation_chunk
        del X_val
        del y_val
        del probabilities

    if not y_parts:

        raise ValueError(
            "Validation dataset is empty."
        )

    y_true = np.concatenate(y_parts)

    y_probability = np.concatenate(
        probability_parts
    )

    del y_parts
    del probability_parts
    gc.collect()

    if len(np.unique(y_true)) != 2:

        raise ValueError(
            "Validation data must contain both classes."
        )

    print(
        "Validation transactions:",
        f"{validation_rows:,}"
    )

    print(
        "Validation fraud cases:",
        f"{int(y_true.sum()):,}"
    )

    return y_true, y_probability


# ============================================================
# 6. THRESHOLD OPTIMIZATION AND EVALUATION
# ============================================================

def evaluate_model(y_true, probabilities):

    precision_values, recall_values, thresholds = (
        precision_recall_curve(
            y_true,
            probabilities,
        )
    )

    if len(thresholds) == 0:

        best_threshold = 0.5

    else:

        f1_values = (
            2
            * precision_values[:-1]
            * recall_values[:-1]
            / (
                precision_values[:-1]
                + recall_values[:-1]
                + 1e-12
            )
        )

        best_index = int(
            np.argmax(f1_values)
        )

        best_threshold = float(
            thresholds[best_index]
        )

    predictions = (
        probabilities >= best_threshold
    ).astype(np.int8)

    tn, fp, fn, tp = confusion_matrix(
        y_true,
        predictions,
        labels=[0, 1],
    ).ravel()

    false_positive_rate = (
        fp / (fp + tn)
        if (fp + tn) > 0
        else 0.0
    )

    metrics = {
        "validation_transactions": int(len(y_true)),
        "validation_fraud_cases": int(y_true.sum()),

        "validation_fraud_rate": float(
            y_true.mean()
        ),

        "optimized_threshold": best_threshold,

        "accuracy": float(
            accuracy_score(y_true, predictions)
        ),

        "precision": float(
            precision_score(
                y_true,
                predictions,
                zero_division=0,
            )
        ),

        "recall": float(
            recall_score(
                y_true,
                predictions,
                zero_division=0,
            )
        ),

        "f1_score": float(
            f1_score(
                y_true,
                predictions,
                zero_division=0,
            )
        ),

        "roc_auc": float(
            roc_auc_score(
                y_true,
                probabilities,
            )
        ),

        "pr_auc_average_precision": float(
            average_precision_score(
                y_true,
                probabilities,
            )
        ),

        "false_positive_rate": float(
            false_positive_rate
        ),

        "true_positives": int(tp),
        "true_negatives": int(tn),
        "false_positives": int(fp),
        "false_negatives": int(fn),
    }

    return metrics


# ============================================================
# 7. TRAIN, EVALUATE AND SAVE MODELS
# ============================================================

def train_models(X_train, y_train):

    print("\n[3/7] Building model configurations...")

    models = build_models()

    all_metrics = {}

    for model_number, (name, model) in enumerate(
        models.items(),
        start=1,
    ):

        print("\n" + "=" * 65)
        print(f"MODEL {model_number}/3: {name}")
        print("=" * 65)

        print("\n[4/7] Training model...")

        model.fit(
            X_train,
            y_train,
        )

        print("Training completed.")

        # Evaluate on natural, unbalanced validation data.
        y_true, probabilities = get_validation_predictions(
            model
        )

        print("\n[5/7] Calculating evaluation metrics...")

        metrics = evaluate_model(
            y_true,
            probabilities,
        )

        metrics["model_name"] = name

        all_metrics[name] = metrics

        print("\nVALIDATION RESULTS")

        for metric_name, value in metrics.items():

            if isinstance(value, float):

                print(
                    f"{metric_name}: {value:.6f}"
                )

            else:

                print(
                    f"{metric_name}: {value}"
                )

        # Save the complete fitted pipeline.
        filename = (
            name.lower()
            .replace(" ", "_")
            + ".joblib"
        )

        model_path = MODEL_DIR / filename

        joblib.dump(
            model,
            model_path,
            compress=3,
        )

        print(
            f"\nSaved model: {model_path}"
        )

        # Save individual validation metrics.
        metrics_path = (
            EVALUATION_DIR
            / (
                name.lower().replace(" ", "_")
                + "_metrics.json"
            )
        )

        with open(
            metrics_path,
            "w",
            encoding="utf-8",
        ) as file:

            json.dump(
                metrics,
                file,
                indent=4,
            )

        del model
        del y_true
        del probabilities

        gc.collect()

    del models
    gc.collect()

    return all_metrics


# ============================================================
# 8. SELECT BEST MODEL USING VALIDATION PR-AUC
# ============================================================

def select_best_model(all_metrics):

    print("\n[6/7] Comparing models...")

    comparison = pd.DataFrame(
        [
            {
                "Model": name,
                "PR_AUC": metrics[
                    "pr_auc_average_precision"
                ],
                "ROC_AUC": metrics["roc_auc"],
                "Precision": metrics["precision"],
                "Recall": metrics["recall"],
                "F1": metrics["f1_score"],
                "Threshold": metrics[
                    "optimized_threshold"
                ],
                "False_Positive_Rate": metrics[
                    "false_positive_rate"
                ],
            }
            for name, metrics in all_metrics.items()
        ]
    )

    comparison = comparison.sort_values(
        by="PR_AUC",
        ascending=False,
    )

    comparison_path = (
        EVALUATION_DIR
        / "model_comparison.csv"
    )

    comparison.to_csv(
        comparison_path,
        index=False,
    )

    print("\nMODEL COMPARISON")

    print(
        comparison.to_string(index=False)
    )

    best_row = comparison.iloc[0]

    best_model_name = str(
        best_row["Model"]
    )

    best_model_filename = (
        best_model_name.lower()
        .replace(" ", "_")
        + ".joblib"
    )

    best_model_info = {
        "best_model": best_model_name,
        "selection_metric": "Validation PR-AUC (Average Precision)",
        "best_validation_pr_auc": float(
            best_row["PR_AUC"]
        ),
        "model_path": str(
            MODEL_DIR / best_model_filename
        ),
        "validation_threshold": float(
            best_row["Threshold"]
        ),
        "test_data_used": False,
    }

    with open(
        EVALUATION_DIR / "best_model.json",
        "w",
        encoding="utf-8",
    ) as file:

        json.dump(
            best_model_info,
            file,
            indent=4,
        )

    print("\nBEST MODEL:", best_model_name)

    print(
        "Validation PR-AUC:",
        f"{best_row['PR_AUC']:.6f}"
    )

    return best_model_info


# ============================================================
# MAIN EXECUTION
# ============================================================

def main():

    print("=" * 65)
    print("              FRAUDLENS AI - MODEL TRAINING")
    print("=" * 65)

    print("\nTraining period: Steps 1-350")
    print("Validation period: Steps 351-500")
    print("Test period: Steps 501-743 (NOT USED)")

    check_dataset()

    X_train, y_train = load_training_sample()

    gc.collect()

    all_metrics = train_models(
        X_train,
        y_train,
    )

    del X_train
    del y_train
    gc.collect()

    best_model_info = select_best_model(
        all_metrics
    )

    print("\n[7/7] Training pipeline completed.")

    print("\n" + "=" * 65)
    print("             FRAUDLENS AI - SUMMARY")
    print("=" * 65)

    print("Models trained:", len(all_metrics))

    print(
        "Best model:",
        best_model_info["best_model"]
    )

    print(
        "Best validation PR-AUC:",
        f"{best_model_info['best_validation_pr_auc']:.6f}"
    )

    print("\nSaved models:", MODEL_DIR)

    print("Evaluation reports:", EVALUATION_DIR)

    print("\nIMPORTANT:")
    print("The test dataset has not been used.")
    print("Final test evaluation will happen after model selection.")

    print("\nAll operations completed.")


if __name__ == "__main__":

    main()
