
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import case, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.app.database.connection import get_db
from backend.app.database.models import TransactionRecord


router = APIRouter(tags=["Model Monitoring"])


@router.get("/monitoring/summary")
def monitoring_summary(db: Session = Depends(get_db)):
    try:
        total = db.scalar(
            select(func.count(TransactionRecord.id))
        ) or 0

        flagged = db.scalar(
            select(func.count(TransactionRecord.id)).where(
                TransactionRecord.prediction.is_(True)
            )
        ) or 0

        average_score = db.scalar(
            select(func.avg(TransactionRecord.fraud_score))
        )

        highest_score = db.scalar(
            select(func.max(TransactionRecord.fraud_score))
        )

        lowest_score = db.scalar(
            select(func.min(TransactionRecord.fraud_score))
        )

        return {
            "status": "success",
            "monitoring": {
                "total_predictions": int(total),
                "flagged_predictions": int(flagged),
                "not_flagged_predictions": int(total - flagged),
                "flagged_rate_percent": round(
                    (flagged / total) * 100, 2
                ) if total else 0.0,
                "average_model_score_percent": round(
                    float(average_score) * 100, 2
                ) if average_score is not None else 0.0,
                "highest_model_score_percent": round(
                    float(highest_score) * 100, 2
                ) if highest_score is not None else 0.0,
                "lowest_model_score_percent": round(
                    float(lowest_score) * 100, 2
                ) if lowest_score is not None else 0.0,
                "interpretation": (
                    "Monitoring statistics describe model predictions, "
                    "not confirmed fraud or measured model accuracy."
                )
            }
        }

    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve monitoring summary."
        ) from exc


@router.get("/monitoring/risk-distribution")
def risk_distribution(db: Session = Depends(get_db)):
    try:
        risk_category = case(
            (TransactionRecord.fraud_score >= 0.9666569162010833, "HIGH"),
            (TransactionRecord.fraud_score >= 0.70, "MEDIUM"),
            else_="LOW"
        ).label("risk_category")

        statement = (
            select(
                risk_category,
                func.count(TransactionRecord.id).label("total")
            )
            .group_by(risk_category)
            .order_by(risk_category)
        )

        rows = db.execute(statement).all()

        distribution = {
            "HIGH": 0,
            "MEDIUM": 0,
            "LOW": 0
        }

        for row in rows:
            distribution[row.risk_category] = int(row.total)

        return {
            "status": "success",
            "risk_distribution": [
                {
                    "risk_category": category,
                    "total_transactions": count
                }
                for category, count in distribution.items()
            ],
            "interpretation": (
                "Risk categories are based on model scores. "
                "HIGH uses the configured decision threshold."
            )
        }

    except SQLAlchemyError as exc:
        raise HTTPException(
            status_code=503,
            detail="Unable to retrieve risk distribution."
        ) from exc
