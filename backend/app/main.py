import os
from datetime import datetime, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.app.api.routes.transactions import router as transactions_router
from backend.app.api.routes.analytics import router as analytics_router
from backend.app.api.routes.monitoring import router as monitoring_router

from backend.app.database.connection import initialize_database


frontend_origins = os.getenv(
    "FRONTEND_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173"
)

allowed_origins = [
    origin.strip().rstrip("/")
    for origin in frontend_origins.split(",")
    if origin.strip()
]


app = FastAPI(
    title="FraudLens AI",
    description="Intelligent Fraud Detection and Risk Monitoring Platform",
    version="1.0.0"
)


app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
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
