"""Load a pretrained TensorFlow docTR model once, then reuse it."""
import os
import cv2


class OCREngine:
    def __init__(self):
        self.model = None
        self.verified = False

    def load(self):
        if self.model is None:

            # Must be configured before importing TensorFlow or docTR.
            os.environ["USE_TF"] = "1"
            os.environ["USE_TORCH"] = "0"
            os.environ["TF_USE_LEGACY_KERAS"] = "1"
            os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
            from doctr.models import ocr_predictor

            self.model = ocr_predictor(
                det_arch="db_mobilenet_v3_large",
                reco_arch="crnn_mobilenet_v3_small",
                pretrained=True,
                assume_straight_pages=True,
            )

    def recognize(self, image):
        self.load()
        rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        result = self.model([rgb])
        words = []
        for page in result.pages:
            for block in page.blocks:
                for line in block.lines:
                    for word in line.words:
                        
                        # Straight-page geometry is ((x1,y1),(x2,y2)), normalized.
                        (x1, y1), (x2, y2) = word.geometry
                        words.append({"text": word.value,"confidence": float(word.confidence),"box": [float(x1), float(y1), float(x2), float(y2)]})
                        
        self.verified = True  # At least one real inference completed; not an accuracy guarantee.
        return result.render(), words
