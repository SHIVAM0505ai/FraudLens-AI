# FraudLens AI - Final Model Package

## Selected Model
Random Forest Classifier

## Intended Use
Pre-transaction fraud risk screening using information available
before transaction completion.

## Dataset
Synthetic PaySim financial transaction dataset.

## Final Test Results
- Transactions: 300,813
- Fraud cases: 2,652
- Precision: 97.85%
- Recall: 73.79%
- F1-score: 84.14%
- ROC-AUC: 99.96%
- PR-AUC: 96.16%
- False positives: 43
- False negatives: 695

## Model Threshold
0.9666569162010833

The threshold was selected using validation data.
No test-based threshold tuning was performed.

## Important Limitations
- PaySim is a synthetic dataset.
- Results do not establish performance on real banking data.
- Training used a 20:1 legitimate-to-fraud sampled dataset.
- Model scores are not calibrated real-world fraud probabilities.
- Validate feature availability and model performance before deployment.
- The test set has a different fraud prevalence from validation.

## Model Features
step
type
amount
oldbalanceOrg
oldbalanceDest
origin_insufficient_balance
destination_initial_zero
log_amount

## Loading the Model

```python
import joblib

model = joblib.load("models/random_forest.joblib")
```

Use the feature order stored in model_metadata.json.