from pydantic_settings import BaseSettings
from typing import Literal


class Settings(BaseSettings):
    # Server Configuration
    host: str = "0.0.0.0"
    port: int = 8000
    debug: bool = True
    
    # Face Detection Settings
    face_confidence_threshold: float = 0.7
    min_detection_confidence: float = 0.5
    min_tracking_confidence: float = 0.5
    
    # Image Processing
    max_image_size: int = 1920
    jpeg_quality: int = 85
    
    # Logging
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    
    class Config:
        env_file = ".env"
        case_sensitive = False


settings = Settings() 