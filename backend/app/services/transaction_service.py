import math
from decimal import Decimal

from sqlalchemy.orm import Session

from backend.app.database.models import TransactionRecord
from backend.app.schemas.transaction import TransactionRequest


def save_prediction_record(
    db: Session,
    transaction: TransactionRequest,
    result: dict
) -> TransactionRecord:
    """Add a prediction to the transaction history."""

    amount = transaction.amount
    old_balance_orig = transaction.old_balance_orig
    old_balance_dest = transaction.old_balance_dest

    record = TransactionRecord(
        step=transaction.step,
        transaction_type=transaction.transaction_type,
        amount=Decimal(str(amount)),
        old_balance_orig=Decimal(str(old_balance_orig)),
        old_balance_dest=Decimal(str(old_balance_dest)),
        origin_insufficient_balance=amount > old_balance_orig,
        destination_initial_zero=old_balance_dest == 0,
        log_amount=Decimal(str(math.log1p(amount))),
        fraud_score=Decimal(str(result["fraud_score"])),
        risk_score_percent=Decimal(str(result["risk_score_percent"])),
        decision_threshold=Decimal(str(result["decision_threshold"])),
        prediction=bool(result["prediction"]),
        decision=result["decision"],
        model_name=result["model"],
        experiment=result["experiment"],
        dataset=result["dataset"]
    )

    db.add(record)
    db.flush()

    return record
