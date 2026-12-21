
from typing import Literal

from pydantic import BaseModel, Field


class PredictionResponse(BaseModel):
    """Schema for an individual fraud prediction."""

    transaction_id: str

    is_fraud: bool

    fraud_probability: float = Field(
        ge=0.0,
        le=1.0
    )

    risk_level: Literal[
        "LOW",
        "MEDIUM",
        "HIGH"
    ]

    model_version: str

    explanation: list[str] = Field(
        default_factory=list
    )


class BatchPredictionResponse(BaseModel):
    """Schema for batch fraud prediction results."""

    total_transactions: int

    fraud_detected: int

    results: list[PredictionResponse]
