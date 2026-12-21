from pathlib import Path

import pandas as pd


# --------------------------------------------------
# PATH CONFIGURATION
# --------------------------------------------------

PROJECT_ROOT = Path(__file__).resolve().parent.parent

DATASET_PATH = (
    PROJECT_ROOT
    / "ml"
    / "data"
    / "raw"
    / "PS_20174392719_1491204439457_log.csv"
)


# --------------------------------------------------
# LOAD DATASET
# --------------------------------------------------

print("=" * 65)
print("          FRAUDLENS AI - FRAUD PATTERN ANALYSIS")
print("=" * 65)

if not DATASET_PATH.exists():
    raise FileNotFoundError(f"Dataset not found: {DATASET_PATH}")

print("\nLoading dataset...")

df = pd.read_csv(DATASET_PATH)

print(f"Loaded {len(df):,} transactions.")


# --------------------------------------------------
# 1. FRAUD BY TRANSACTION TYPE
# --------------------------------------------------

print("\n1. FRAUD BY TRANSACTION TYPE")
print("-" * 65)

fraud_by_type = (
    df.groupby("type")
    .agg(
        total_transactions=("isFraud", "size"),
        fraud_transactions=("isFraud", "sum")
    )
)

fraud_by_type["legitimate_transactions"] = (
    fraud_by_type["total_transactions"]
    - fraud_by_type["fraud_transactions"]
)

fraud_by_type["fraud_percentage"] = (
    fraud_by_type["fraud_transactions"]
    / fraud_by_type["total_transactions"]
    * 100
)

print(fraud_by_type.round(4).to_string())


# --------------------------------------------------
# 2. FRAUD TRANSACTION AMOUNTS
# --------------------------------------------------

print("\n2. FRAUD TRANSACTION AMOUNTS")
print("-" * 65)

fraud_amounts = df.loc[df["isFraud"] == 1, "amount"]

print(f"Total fraud transactions: {len(fraud_amounts):,}")
print(f"Minimum amount: {fraud_amounts.min():,.2f}")
print(f"Maximum amount: {fraud_amounts.max():,.2f}")
print(f"Average amount: {fraud_amounts.mean():,.2f}")
print(f"Median amount: {fraud_amounts.median():,.2f}")


# --------------------------------------------------
# 3. FRAUD BY TRANSACTION TYPE AND AMOUNT
# --------------------------------------------------

print("\n3. FRAUD AMOUNT BY TRANSACTION TYPE")
print("-" * 65)

fraud_amount_by_type = (
    df[df["isFraud"] == 1]
    .groupby("type")["amount"]
    .agg(["count", "mean", "median", "min", "max"])
)

print(fraud_amount_by_type.round(2).to_string())


# --------------------------------------------------
# 4. FRAUD BY TRANSACTION STEP
# --------------------------------------------------

print("\n4. FRAUD DISTRIBUTION BY TIME STEP")
print("-" * 65)

fraud_by_step = (
    df.groupby("step")
    .agg(
        total_transactions=("isFraud", "size"),
        fraud_transactions=("isFraud", "sum")
    )
)

fraud_by_step["fraud_rate_percentage"] = (
    fraud_by_step["fraud_transactions"]
    / fraud_by_step["total_transactions"]
    * 100
)

print("\nSteps with the highest fraud rates:")

print(
    fraud_by_step.sort_values(
        "fraud_rate_percentage",
        ascending=False
    ).head(10).round(4).to_string()
)


# --------------------------------------------------
# 5. FRAUD BY FLAGGED STATUS
# --------------------------------------------------

print("\n5. FRAUD BY FLAGGED STATUS")
print("-" * 65)

flag_analysis = pd.crosstab(
    df["isFlaggedFraud"],
    df["isFraud"],
    margins=True
)

print(flag_analysis.to_string())


# --------------------------------------------------
# 6. BALANCE DIFFERENCES
# --------------------------------------------------

print("\n6. BALANCE DIFFERENCE ANALYSIS")
print("-" * 65)

df["origin_balance_error"] = (
    df["oldbalanceOrg"]
    - df["amount"]
    - df["newbalanceOrig"]
)

df["destination_balance_error"] = (
    df["oldbalanceDest"]
    + df["amount"]
    - df["newbalanceDest"]
)

balance_analysis = (
    df.groupby("isFraud")[
        ["origin_balance_error", "destination_balance_error"]
    ]
    .agg(["mean", "median", "std"])
)

print(balance_analysis.round(2).to_string())


# --------------------------------------------------
# 7. FRAUD TRANSACTION TYPE COUNTS
# --------------------------------------------------

print("\n7. FRAUD TRANSACTION TYPES")
print("-" * 65)

print(
    df.loc[df["isFraud"] == 1, "type"]
    .value_counts()
    .to_string()
)


# --------------------------------------------------
# COMPLETION
# --------------------------------------------------

print("\n" + "=" * 65)
print("             FRAUD PATTERN ANALYSIS COMPLETED")
print("=" * 65)