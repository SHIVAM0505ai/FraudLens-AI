
from datetime import datetime, timezone

from fastapi import FastAPI

from backend.app.api.routes.transactions import router as transactions_router
from backend.app.api.routes.analytics import router as analytics_router
from backend.app.api.routes.monitoring import router as monitoring_router

from backend.app.database.connection import initialize_database


app = FastAPI(
    title="FraudLens AI",
    description="Intelligent Fraud Detection and Risk Monitoring Platform",
    version="1.0.0"
)


@app.on_event("startup")
def startup_event():
    initialize_database()


app.include_router(transactions_router)
app.include_router(analytics_router)
app.include_router(monitoring_router)


@app.get("/")
def home():
    return {
        "project": "FraudLens AI",
        "message": "Intelligent Fraud Detection Platform",
        "status": "running",
        "documentation": "/docs"
    }


@app.get("/health")
def health_check():
    return {
        "status": "healthy",
        "service": "FraudLens AI API",
        "timestamp": datetime.now(timezone.utc).isoformat()
    }

