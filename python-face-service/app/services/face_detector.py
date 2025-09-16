import cv2
import numpy as np
import mediapipe as mp
from typing import Optional, Tuple, List
import logging

from ..config.settings import settings
from ..utils.image_utils import resize_image, convert_to_rgb, validate_image, normalize_bounding_box

logger = logging.getLogger(__name__)


class FaceDetector:
    def __init__(self):
        self.mp_face_detection = mp.solutions.face_detection
        self.mp_drawing = mp.solutions.drawing_utils
        
        self.face_detection = self.mp_face_detection.FaceDetection(
            model_selection=0,  # 0 for images within 2 meters
            min_detection_confidence=settings.min_detection_confidence
        )
        
        logger.info("MediaPipe Face Detector initialized")
    
    def detect_faces(self, image: np.ndarray) -> Tuple[bool, Optional[float], Optional[List[float]], str]:
        """
        Detect faces in image using MediaPipe
        
        Returns:
            - success: bool
            - confidence: Optional[float] 
            - bounding_box: Optional[List[float]]
            - message: str
        """
        try:
            # Validate input image
            if not validate_image(image):
                return False, None, None, "Invalid image provided"
            
            # Resize image if too large
            processed_image = resize_image(image, settings.max_image_size)
            
            # Convert to RGB for MediaPipe
            rgb_image = convert_to_rgb(processed_image)
            
            # Perform face detection
            results = self.face_detection.process(rgb_image)
            
            if not results.detections:
                return False, None, None, "No faces detected in image"
            
            # Get the most confident detection
            best_detection = max(results.detections, key=lambda d: d.score[0])
            confidence = float(best_detection.score[0])
            
            # Check confidence threshold
            if confidence < settings.face_confidence_threshold:
                return False, confidence, None, f"Face confidence {confidence:.2f} below threshold {settings.face_confidence_threshold}"
            
            # Extract bounding box
            bbox = self._extract_bounding_box(best_detection, rgb_image.shape)
            normalized_bbox = normalize_bounding_box(bbox, rgb_image.shape)
            
            logger.info(f"Face detected with confidence: {confidence:.3f}")
            return True, confidence, normalized_bbox, "Face detected successfully"
            
        except Exception as e:
            logger.error(f"Face detection error: {str(e)}")
            return False, None, None, f"Face detection failed: {str(e)}"
    
    def _extract_bounding_box(self, detection, image_shape: Tuple[int, int, int]) -> Tuple[int, int, int, int]:
        """
        Extract bounding box coordinates from MediaPipe detection
        """
        height, width = image_shape[:2]
        bbox = detection.location_data.relative_bounding_box
        
        x = int(bbox.xmin * width)
        y = int(bbox.ymin * height)
        w = int(bbox.width * width)
        h = int(bbox.height * height)
        
        # Ensure coordinates are within image bounds
        x = max(0, x)
        y = max(0, y)
        w = min(w, width - x)
        h = min(h, height - y)
        
        return (x, y, w, h)
    
    def get_face_count(self, image: np.ndarray) -> int:
        """
        Count number of faces in image
        """
        try:
            if not validate_image(image):
                return 0
            
            processed_image = resize_image(image, settings.max_image_size)
            rgb_image = convert_to_rgb(processed_image)
            
            results = self.face_detection.process(rgb_image)
            
            if not results.detections:
                return 0
            
            # Count faces above confidence threshold
            valid_faces = [d for d in results.detections 
                          if d.score[0] >= settings.face_confidence_threshold]
            
            return len(valid_faces)
            
        except Exception as e:
            logger.error(f"Face counting error: {str(e)}")
            return 0 