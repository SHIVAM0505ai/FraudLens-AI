
from pathlib import Path

import numpy as np
import pandas as pd


# ============================================================
# FRAUDLENS AI - FEATURE ENGINEERING
# ============================================================

PROJECT_ROOT = Path(__file__).resolve().parents[2]

DATA_DIR = PROJECT_ROOT / "ml" / "data"

INPUT_PATH = (
    DATA_DIR
    / "raw"
    / "PS_20174392719_1491204439457_log.csv"
)

OUTPUT_DIR = DATA_DIR / "processed"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

OUTPUT_PATH = OUTPUT_DIR / "paysim_features.csv"

TARGET = "isFraud"

REQUIRED_COLUMNS = [
    "step",
    "type",
    "amount",
    "oldbalanceOrg",
    "newbalanceOrig",
    "oldbalanceDest",
    "newbalanceDest",
    TARGET,
]


# ============================================================
# 1. LOAD DATASET
# ============================================================

def load_dataset():

    print("\n[1/5] Loading PaySim dataset...")

    if not INPUT_PATH.exists():
        raise FileNotFoundError(
            f"Dataset not found: {INPUT_PATH}"
        )

    df = pd.read_csv(
        INPUT_PATH,
        usecols=REQUIRED_COLUMNS,
        dtype={
            "step": "int32",
            "type": "category",
            "amount": "float64",
            "oldbalanceOrg": "float64",
            "newbalanceOrig": "float64",
            "oldbalanceDest": "float64",
            "newbalanceDest": "float64",
            TARGET: "int8",
        },
    )

    print(f"Dataset loaded: {df.shape[0]:,} rows")
    print(f"Columns loaded: {df.shape[1]}")

    return df


# ============================================================
# 2. VALIDATE DATASET
# ============================================================

def validate_dataset(df):

    print("\n[2/5] Validating dataset...")

    if df.empty:
        raise ValueError("Dataset is empty.")

    missing_values = df.isnull().sum()

    if missing_values.any():
        raise ValueError(
            f"Missing values detected:\n{missing_values[missing_values > 0]}"
        )

    if not df[TARGET].isin([0, 1]).all():
        raise ValueError(
            "Target column contains invalid labels."
        )

    numeric_columns = [
        "step",
        "amount",
        "oldbalanceOrg",
        "newbalanceOrig",
        "oldbalanceDest",
        "newbalanceDest",
    ]

    numeric_values = df[numeric_columns].to_numpy()

    if not np.isfinite(numeric_values).all():
        raise ValueError(
            "Infinite or invalid numeric values detected."
        )

    if (df[numeric_columns] < 0).any().any():
        raise ValueError(
            "Negative values detected in non-negative transaction fields."
        )

    print("Dataset validation successful.")

    return df


# ============================================================
# 3. CREATE FINANCIAL FEATURES
# ============================================================

def create_features(df):

    print("\n[3/5] Creating financial features...")

    df = df.copy()

    # Origin account balance inconsistency
    df["origin_balance_error"] = (
        df["oldbalanceOrg"]
        - df["amount"]
        - df["newbalanceOrig"]
    )

    # Destination account balance inconsistency
    df["destination_balance_error"] = (
        df["oldbalanceDest"]
        + df["amount"]
        - df["newbalanceDest"]
    )

    # Whether the origin account was emptied
    df["origin_balance_emptied"] = (
        (df["oldbalanceOrg"] > 0)
        & (df["newbalanceOrig"] == 0)
    ).astype("int8")

    # Whether transaction amount exceeded origin balance
    df["origin_insufficient_balance"] = (
        df["amount"] > df["oldbalanceOrg"]
    ).astype("int8")

    # Whether destination account initially had zero balance
    df["destination_initial_zero"] = (
        df["oldbalanceDest"] == 0
    ).astype("int8")

    # Log transformation for highly skewed transaction amounts
    df["log_amount"] = np.log1p(df["amount"])

    # Convert transaction type into a standard string column
    df["type"] = df["type"].astype("string")

    print("Financial features created successfully.")

    return df


# ============================================================
# 4. VALIDATE ENGINEERED FEATURES
# ============================================================

def validate_features(df):

    print("\n[4/5] Validating engineered features...")

    if TARGET not in df.columns:
        raise ValueError("Target column is missing.")

    feature_columns = [
        column for column in df.columns
        if column != TARGET
    ]

    numeric_features = df[feature_columns].select_dtypes(
        include=[np.number]
    )

    if not np.isfinite(
        numeric_features.to_numpy()
    ).all():

        raise ValueError(
            "Invalid numeric values found after feature engineering."
        )

    if not set(df[TARGET].unique()).issubset({0, 1}):
        raise ValueError(
            "Unexpected target labels found."
        )

    print("Feature validation successful.")


# ============================================================
# 5. SAVE PROCESSED DATASET
# ============================================================

def save_dataset(df):

    print("\n[5/5] Saving processed dataset...")

    df.to_csv(
        OUTPUT_PATH,
        index=False,
    )

    if not OUTPUT_PATH.exists():
        raise RuntimeError(
            "Processed dataset was not created."
        )

    print("\nFeature engineering completed successfully.")

    print(f"Output file: {OUTPUT_PATH}")

    print(
        f"Processed dataset size: "
        f"{OUTPUT_PATH.stat().st_size / (1024 * 1024):.2f} MB"
    )


# ============================================================
# MAIN EXECUTION
# ============================================================

def main():

    print("=" * 65)
    print("             FRAUDLENS AI - FEATURE ENGINEERING")
    print("=" * 65)

    df = load_dataset()

    df = validate_dataset(df)

    df = create_features(df)

    validate_features(df)

    save_dataset(df)

    print("\nFinal dataset shape:", df.shape)

    print("\nFraud distribution:")

    print(
        df[TARGET]
        .value_counts()
        .rename(index={
            0: "Legitimate",
            1: "Fraud",
        })
    )

    print("\nAll operations completed.")


if __name__ == "__main__":
    main()
