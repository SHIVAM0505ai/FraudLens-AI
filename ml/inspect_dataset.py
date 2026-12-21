from pathlib import Path
import pandas as pd

# Project paths
PROJECT_ROOT = Path(__file__).resolve().parent.parent

DATASET_PATH = (
    PROJECT_ROOT
    / "ml"
    / "data"
    / "raw"
    / "PS_20174392719_1491204439457_log.csv"
)

print("=" * 60)
print("             FRAUDLENS AI - DATASET INSPECTION")
print("=" * 60)

# Check dataset
if not DATASET_PATH.exists():
    raise FileNotFoundError(
        f"Dataset not found: {DATASET_PATH}"
    )

print("\nLoading dataset...")

df = pd.read_csv(DATASET_PATH)

# Dataset dimensions
print("\n1. DATASET DIMENSIONS")
print("-" * 40)
print(f"Total transactions: {df.shape[0]:,}")
print(f"Total columns: {df.shape[1]}")

# Column information
print("\n2. COLUMN NAMES")
print("-" * 40)
print(df.columns.tolist())

# First records
print("\n3. FIRST FIVE TRANSACTIONS")
print("-" * 40)
print(df.head().to_string(index=False))

# Data types
print("\n4. DATA TYPES")
print("-" * 40)
print(df.dtypes)

# Missing values
print("\n5. MISSING VALUES")
print("-" * 40)
print(df.isnull().sum())

# Duplicate records
print("\n6. DUPLICATE RECORDS")
print("-" * 40)
print(f"Duplicate rows: {df.duplicated().sum():,}")

# Fraud distribution
print("\n7. FRAUD DISTRIBUTION")
print("-" * 40)

if "isFraud" in df.columns:
    print(df["isFraud"].value_counts())
    print("\nFraud percentage:")
    print((df["isFraud"].value_counts(normalize=True) * 100).round(4))

# Transaction types
print("\n8. TRANSACTION TYPES")
print("-" * 40)
print(df["type"].value_counts())

# Statistical summary
print("\n9. STATISTICAL SUMMARY")
print("-" * 40)
print(df.describe().to_string())

print("\n" + "=" * 60)
print("          DATASET INSPECTION COMPLETED")
print("=" * 60)