
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import Date, Integer, cast, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.app.database.connection import get_db
from backend.app.database.models import TransactionRecord


router = APIRouter(tags=["Analytics"])


@router.get("/metrics")
def get_overview_metrics(
    db: Session = Depends(get_db)
):
    """Return overall transaction and model-decision statistics."""

    try:
        total = db.scalar(
            select(func.count(TransactionRecord.id))
        ) or 0

        flagged = db.scalar(
            select(func.count(TransactionRecord.id)).where(
                TransactionRecord.prediction.is_(True)
            )
        ) or 0

        not_flagged = total - flagged

        total_amount = db.scalar(
            select(
                func.coalesce(
                    func.sum(TransactionRecord.amount),
                    0
                )
            )
        ) or 0

        average_score = db.scalar(
            select(func.avg(TransactionRecord.fraud_score))
        )

        average_risk = (
            float(average_score) * 100
            if average_score is not None
            else 0.0
        )

        flagged_percentage = (
            (flagged / total) * 100
            if total > 0
            else 0.0
        )

        return {
            "status": "success",
            "dataset": "Synthetic PaySim",
            "total_transactions": total,
            "flagged_transactions": flagged,
            "not_flagged_transactions": not_flagged,
            "flagged_percentage": round(flagged_percentage, 2),
            "total_transaction_amount": round(
                float(total_amount), 2
            ),
            "average_model_score_percent": round(
                average_risk, 2
            ),
            "interpretation": (
                "Flagged counts represent model decisions, "
                "not confirmed fraud cases."
            )
        }

    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to calculate overview metrics."
        ) from exc


@router.get("/metrics/by-type")
def get_metrics_by_type(
    db: Session = Depends(get_db)
):
    """Return transaction statistics grouped by transaction type."""

    try:
        flagged_count = func.sum(
            cast(TransactionRecord.prediction, Integer)
        ).label("flagged")

        statement = (
            select(
                TransactionRecord.transaction_type,
                func.count(TransactionRecord.id).label("total"),
                func.coalesce(
                    flagged_count, 0
                ).label("flagged"),
                func.coalesce(
                    func.sum(TransactionRecord.amount), 0
                ).label("total_amount")
            )
            .group_by(TransactionRecord.transaction_type)
            .order_by(TransactionRecord.transaction_type)
        )

        rows = db.execute(statement).all()

        results = []

        for row in rows:
            total = int(row.total)
            flagged = int(row.flagged)
            not_flagged = total - flagged

            results.append({
                "transaction_type": row.transaction_type,
                "total_transactions": total,
                "flagged_transactions": flagged,
                "not_flagged_transactions": not_flagged,
                "flagged_percentage": round(
                    (flagged / total) * 100 if total else 0,
                    2
                ),
                "total_amount": round(
                    float(row.total_amount), 2
                )
            })

        return {
            "status": "success",
            "transaction_types": results
        }

    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to calculate transaction-type metrics."
        ) from exc


@router.get("/metrics/trends")
def get_transaction_trends(
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db)
):
    """Return daily transaction and flagged-decision trends."""

    try:
        start_date = date.today() - timedelta(days=days - 1)

        day_column = cast(
            TransactionRecord.created_at,
            Date
        ).label("transaction_date")

        flagged_count = func.sum(
            cast(TransactionRecord.prediction, Integer)
        ).label("flagged")

        statement = (
            select(
                day_column,
                func.count(TransactionRecord.id).label("total"),
                func.coalesce(
                    flagged_count, 0
                ).label("flagged")
            )
            .where(
                TransactionRecord.created_at >= start_date
            )
            .group_by(day_column)
            .order_by(day_column)
        )

        rows = db.execute(statement).all()

        trends = []

        for row in rows:
            total = int(row.total)
            flagged = int(row.flagged)

            trends.append({
                "date": row.transaction_date.isoformat(),
                "total_transactions": total,
                "flagged_transactions": flagged,
                "not_flagged_transactions": total - flagged
            })

        return {
            "status": "success",
            "period_days": days,
            "start_date": start_date.isoformat(),
            "daily_trends": trends
        }

    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to calculate transaction trends."
        ) from exc
