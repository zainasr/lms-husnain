import cv2
import numpy as np
from PIL import Image
from typing import Tuple, Optional, List
import logging

logger = logging.getLogger(__name__)


def resize_image(image: np.ndarray, max_size: int = 1920) -> np.ndarray:
    """
    Resize image while maintaining aspect ratio
    """
    height, width = image.shape[:2]
    
    if max(height, width) <= max_size:
        return image
    
    if width > height:
        new_width = max_size
        new_height = int(height * (max_size / width))
    else:
        new_height = max_size
        new_width = int(width * (max_size / height))
    
    resized = cv2.resize(image, (new_width, new_height), interpolation=cv2.INTER_AREA)
    logger.debug(f"Resized image from {width}x{height} to {new_width}x{new_height}")
    
    return resized


def convert_to_rgb(image: np.ndarray) -> np.ndarray:
    """
    Convert BGR image to RGB
    """
    if len(image.shape) == 3 and image.shape[2] == 3:
        return cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    return image


def validate_image(image: np.ndarray) -> bool:
    """
    Validate if image is suitable for face detection
    """
    if image is None or image.size == 0:
        return False
    
    height, width = image.shape[:2]
    if height < 50 or width < 50:
        logger.warning(f"Image too small: {width}x{height}")
        return False
    
    return True


def normalize_bounding_box(bbox: Tuple[int, int, int, int], 
                          image_shape: Tuple[int, int]) -> List[float]:
    """
    Normalize bounding box coordinates to 0-1 range
    """
    height, width = image_shape[:2]
    x, y, w, h = bbox
    
    return [
        x / width,      # normalized x
        y / height,     # normalized y
        w / width,      # normalized width
        h / height      # normalized height
    ] 