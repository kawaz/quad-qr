# /// script
# requires-python = ">=3.11"
# dependencies = ["opencv-python-headless>=4.10", "numpy"]
# ///
"""Reads QR codes with OpenCV and prints one JSON object per image.

Usage: uv run --script scripts/read_opencv.py IMAGE...
Two OpenCV detectors are reported separately: QRCodeDetector (classic) and QRCodeDetectorAruco.
"""

import json
import sys

import cv2


def decode(detector, img):
    try:
        text, points, _ = detector.detectAndDecode(img)
    except cv2.error as e:  # detector failures are reported, not raised
        return {"texts": [], "error": str(e).splitlines()[0]}
    if points is None or text == "":
        return {"texts": [], "error": "not decoded" if points is not None else "not detected"}
    return {"texts": [text]}


def main() -> None:
    classic = cv2.QRCodeDetector()
    aruco = cv2.QRCodeDetectorAruco()
    for path in sys.argv[1:]:
        img = cv2.imread(path, cv2.IMREAD_GRAYSCALE)
        if img is None:
            print(json.dumps({"file": path, "error": "unreadable image"}))
            continue
        print(json.dumps({"file": path, "opencv": decode(classic, img), "opencv-aruco": decode(aruco, img)}))
    sys.stdout.flush()


if __name__ == "__main__":
    main()
