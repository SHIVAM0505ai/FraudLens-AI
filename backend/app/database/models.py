from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    DateTime,
    Index,
    Integer,
    Numeric,
    String,
    func
)
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.database.base import Base


class TransactionRecord(Base):
    """Stores transaction inputs and FraudLens prediction results."""

    __tablename__ = "transaction_records"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
        autoincrement=True
    )

    step: Mapped[int] = mapped_column(
        Integer,
        nullable=False
    )

    transaction_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False
    )

    amount: Mapped[Decimal] = mapped_column(
        Numeric(20, 2),
        nullable=False
    )

    old_balance_orig: Mapped[Decimal] = mapped_column(
        Numeric(20, 2),
        nullable=False
    )

    old_balance_dest: Mapped[Decimal] = mapped_column(
        Numeric(20, 2),
        nullable=False
    )

    origin_insufficient_balance: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False
    )

    destination_initial_zero: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False
    )

    log_amount: Mapped[Decimal] = mapped_column(
        Numeric(20, 8),
        nullable=False
    )

    fraud_score: Mapped[Decimal] = mapped_column(
        Numeric(12, 8),
        nullable=False
    )

    risk_score_percent: Mapped[Decimal] = mapped_column(
        Numeric(7, 4),
        nullable=False
    )

    decision_threshold: Mapped[Decimal] = mapped_column(
        Numeric(12, 10),
        nullable=False
    )

    prediction: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False
    )

    decision: Mapped[str] = mapped_column(
        String(30),
        nullable=False
    )

    model_name: Mapped[str] = mapped_column(
        String(100),
        nullable=False
    )

    experiment: Mapped[str] = mapped_column(
        String(100),
        nullable=False
    )

    dataset: Mapped[str] = mapped_column(
        String(100),
        nullable=False
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False
    )

    __table_args__ = (
        Index("ix_transaction_records_created_at", "created_at"),
        Index("ix_transaction_records_prediction", "prediction"),
        Index("ix_transaction_records_transaction_type", "transaction_type"),
    )
