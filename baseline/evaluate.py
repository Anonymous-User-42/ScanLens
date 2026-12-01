"""Run controlled preprocessing comparisons; writes actual measured results, not estimates."""
import argparse
import csv
from pathlib import Path
from rapidfuzz.distance import Levenshtein
from preprocessing import MODES
from scanner import Scanner, decode_image


def normalize(text):
    # Ignore whitespace/layout differences, retain punctuation and letter case.
    return " ".join(text.split())


def error_rates(expected, predicted):
    expected, predicted = normalize(expected), normalize(predicted)
    if not expected:
        raise ValueError("Ground truth must contain text.")
    return (Levenshtein.distance(expected, predicted) / len(expected),
            Levenshtein.distance(expected.split(), predicted.split()) / len(expected.split()))


def evaluate(truth, output, selected_mode="all"):
    scanner = Scanner()
    with truth.open(newline="", encoding="utf-8") as file:
        rows = [r for r in csv.DictReader(file) if selected_mode in ("all", r["mode"])]
    if not rows:
        raise ValueError("No matching dataset rows.")
    if any(r["mode"] == "text" for r in rows):
        scanner.ocr.load()
        # Warm up inference once outside measurement (same model, no training).
        first = next(r for r in rows if r["mode"] == "text")
        scanner.ocr.recognize(decode_image((truth.parent / first["filename"]).read_bytes()))
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", newline="", encoding="utf-8") as file:
        writer = csv.writer(file)
        writer.writerow(["filename", "condition", "mode", "method", "expected", "predicted", "cer", "wer", "decode_success", "decoder", "preprocessing_ms", "ocr_ms", "code_ms", "total_ms"])
        for row in rows:
            image = decode_image((truth.parent / row["filename"]).read_bytes())
            for method in MODES:
                result, _ = scanner.scan(image, row["mode"], method)
                cer = wer = success = ""
                if row["mode"] == "text":
                    predicted = result["text"]
                    cer, wer = error_rates(row["expected"], predicted)
                else:
                    payloads = [code["text"] for code in result["codes"]]
                    predicted = " | ".join(payloads)
                    success = int(row["expected"] in payloads)
                t = result["timing"]
                writer.writerow([row["filename"], row["condition"], row["mode"], method, row["expected"], predicted, cer, wer, success, result["decoder"], t["preprocessing_ms"], t["ocr_ms"], t["code_ms"], t["total_ms"]])
                print(row["filename"], method, "done")
    print(f"Results written to {output}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--truth", type=Path, default=Path("samples/ground_truth.csv"))
    parser.add_argument("--output", type=Path, default=Path("results/evaluation.csv"))
    parser.add_argument("--mode", choices=["all", "text", "codes"], default="all")
    args = parser.parse_args()
    evaluate(args.truth, args.output, args.mode)
