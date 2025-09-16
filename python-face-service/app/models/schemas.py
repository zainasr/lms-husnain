from pydantic import BaseModel
from typing import List, Optional


class FaceDetectionResponse(BaseModel):
    success: bool
    faces_detected: int
    confidence: Optional[float] = None
    bounding_box: Optional[List[float]] = None
    message: Optional[str] = None


class FaceEmbeddingResponse(BaseModel):
    success: bool
    embedding: Optional[List[float]] = None
    confidence: Optional[float] = None
    message: Optional[str] = None


class FaceComparisonRequest(BaseModel):
    embedding1: List[float]
    embedding2: List[float]


class FaceComparisonResponse(BaseModel):
    success: bool
    similarity: Optional[float] = None
    is_match: Optional[bool] = None
    confidence: Optional[float] = None
    message: Optional[str] = None


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str 