
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.app.database.connection import get_db
from backend.app.database.models import TransactionRecord
from backend.app.schemas.transaction import (
    TransactionRequest,
    BatchTransactionRequest,
)
from backend.app.services.prediction_service import (
    predict_transaction as run_prediction,
)
from backend.app.services.transaction_service import (
    save_prediction_record,
)

router = APIRouter(tags=["Transactions"])


def serialize_transaction(record: TransactionRecord) -> dict:
    """Convert a database record into an API response."""

    return {
        "id": record.id,
        "step": record.step,
        "transaction_type": record.transaction_type,
        "amount": float(record.amount),
        "old_balance_orig": float(record.old_balance_orig),
        "old_balance_dest": float(record.old_balance_dest),
        "origin_insufficient_balance": record.origin_insufficient_balance,
        "destination_initial_zero": record.destination_initial_zero,
        "fraud_score": float(record.fraud_score),
        "risk_score_percent": float(record.risk_score_percent),
        "decision_threshold": float(record.decision_threshold),
        "prediction": int(record.prediction),
        "decision": record.decision,
        "model": record.model_name,
        "experiment": record.experiment,
        "dataset": record.dataset,
        "created_at": (
            record.created_at.isoformat()
            if record.created_at
            else None
        ),
    }


@router.post("/predict")
def predict_transaction(
    transaction: TransactionRequest,
    db: Session = Depends(get_db),
):
    try:
        result = run_prediction(transaction)

        record = save_prediction_record(
            db,
            transaction,
            result,
        )

        db.commit()
        db.refresh(record)

        return {
            "status": "success",
            "prediction_available": True,
            "transaction_record_id": record.id,
            "transaction": transaction.model_dump(),
            "result": result,
            "saved_to_database": True,
        }

    except (FileNotFoundError, RuntimeError) as exc:
        db.rollback()
        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc

    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(
            status_code=503,
            detail="Prediction could not be saved to the database.",
        ) from exc


@router.post("/predict/batch")
def predict_batch(
    batch: BatchTransactionRequest,
    db: Session = Depends(get_db),
):
    results = []

    try:
        for index, transaction in enumerate(batch.transactions):
            prediction = run_prediction(transaction)

            record = save_prediction_record(
                db,
                transaction,
                prediction,
            )

            results.append({
                "transaction_index": index,
                "transaction_record_id": record.id,
                "transaction": transaction.model_dump(),
                "result": prediction,
            })

        flagged_count = sum(
            item["result"]["prediction"] == 1
            for item in results
        )

        db.commit()

        return {
            "status": "success",
            "prediction_available": True,
            "total_transactions": len(results),
            "flagged_transactions": flagged_count,
            "not_flagged_transactions": len(results) - flagged_count,
            "saved_to_database": True,
            "results": results,
        }

    except (FileNotFoundError, RuntimeError) as exc:
        db.rollback()
        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc

    except SQLAlchemyError as exc:
        db.rollback()
        raise HTTPException(
            status_code=503,
            detail="Batch predictions could not be saved to the database.",
        ) from exc


@router.get("/transactions")
def get_transactions(
    limit: int = Query(default=20, ge=1, le=100),
    offset: int = Query(default=0, ge=0),

    decision: str | None = Query(
        default=None,
        pattern="^(FLAGGED_FOR_REVIEW|NOT_FLAGGED)$",
    ),

    transaction_type: str | None = Query(
        default=None,
        pattern="^(PAYMENT|TRANSFER|CASH_OUT|DEBIT|CASH_IN)$",
    ),

    search: str | None = Query(
        default=None,
        max_length=100,
    ),

    db: Session = Depends(get_db),
):
    try:
        filters = []

        if decision:
            filters.append(
                TransactionRecord.decision == decision
            )

        if transaction_type:
            filters.append(
                TransactionRecord.transaction_type == transaction_type
            )

        # Search across the complete database, not just the
        # transactions currently displayed on the frontend.
        if search and search.strip():
            term = search.strip()
            search_pattern = f"%{term}%"

            search_conditions = [
                TransactionRecord.transaction_type.ilike(search_pattern),
                TransactionRecord.decision.ilike(search_pattern),
                TransactionRecord.model_name.ilike(search_pattern),
                TransactionRecord.experiment.ilike(search_pattern),
                TransactionRecord.dataset.ilike(search_pattern),
                cast(TransactionRecord.amount, String).ilike(search_pattern),
            ]

            # Exact ID matching when the search contains only digits.
            if term.isdigit():
                search_conditions.append(
                    TransactionRecord.id == int(term)
                )

            filters.append(or_(*search_conditions))

        total = db.scalar(
            select(func.count())
            .select_from(TransactionRecord)
            .where(*filters)
        )

        records = db.scalars(
            select(TransactionRecord)
            .where(*filters)
            .order_by(
                TransactionRecord.created_at.desc(),
                TransactionRecord.id.desc(),
            )
            .limit(limit)
            .offset(offset)
        ).all()

        return {
            "status": "success",
            "total_records": total or 0,
            "limit": limit,
            "offset": offset,
            "search": search.strip() if search else None,
            "transactions": [
                serialize_transaction(record)
                for record in records
            ],
        }

    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve transaction history.",
        ) from exc


@router.get("/transactions/{transaction_id}")
def get_transaction(
    transaction_id: int,
    db: Session = Depends(get_db),
):
    try:
        record = db.get(TransactionRecord, transaction_id)

        if record is None:
            raise HTTPException(
                status_code=404,
                detail="Transaction record not found.",
            )

        return {
            "status": "success",
            "transaction": serialize_transaction(record),
        }

    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve transaction details.",
        ) from exc
