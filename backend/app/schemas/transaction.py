from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class TransactionRequest(BaseModel):
    """Pre-transaction information required by FraudLens AI."""

    model_config = ConfigDict(extra="forbid")

    step: int = Field(ge=1)

    transaction_type: Literal[
        "PAYMENT",
        "TRANSFER",
        "CASH_OUT",
        "DEBIT",
        "CASH_IN"
    ]

    amount: float = Field(gt=0, allow_inf_nan=False)

    old_balance_orig: float = Field(
        ge=0,
        allow_inf_nan=False
    )

    old_balance_dest: float = Field(
        ge=0,
        allow_inf_nan=False
    )


class BatchTransactionRequest(BaseModel):
    transactions: list[TransactionRequest] = Field(
        min_length=1,
        max_length=500
    )
