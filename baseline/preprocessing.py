"""Image enhancement methods from CPS843. All functions use BGR uint8 images."""
import cv2

MODES = ("original", "grayscale", "equalize", "clahe", "median", "sharpen", "threshold")


def preprocess(image, mode="original"):
    if mode == "original":
        return image.copy()

    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    if mode == "grayscale":
        result = gray
    elif mode == "equalize":
        result = cv2.equalizeHist(gray)
    elif mode == "clahe":
        result = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8)).apply(gray)
    elif mode == "median":
        result = cv2.medianBlur(gray, 3)
    elif mode == "sharpen":
        # Unsharp mask: original + 0.5 * (original - blurred).
        blurred = cv2.GaussianBlur(gray, (3, 3), 0)
        result = cv2.addWeighted(gray, 1.5, blurred, -0.5, 0)
    elif mode == "threshold":
        result = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                                       cv2.THRESH_BINARY, 31, 5)
    else:
        raise ValueError(f"Unknown preprocessing method: {mode}")
    # docTR expects 3 channels; preserve dimensions for bounding boxes.
    return cv2.cvtColor(result, cv2.COLOR_GRAY2BGR)
