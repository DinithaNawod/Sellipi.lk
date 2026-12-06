"""End-to-end training, evaluation, comparison, visualization, and ONNX export pipeline
for Sellipi.lk Brahmi Character Classification (v1).

Usage:
    ml/.venv/Scripts/python ml/train.py --data-dir "c:/Users/ASUS/Downloads/First Batch/First Batch"
"""

from __future__ import annotations

import argparse
import json
import random
import time
from collections import Counter
from pathlib import Path
from typing import Dict, List, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import onnxruntime as ort
import torch
import torch.nn as nn
from PIL import Image
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score
from torch.utils.data import DataLoader, Dataset, WeightedRandomSampler

from models import BrahmiCompactCNN, BrahmiMobileNetV3
from preprocessing import EpigraphyAugment, pil_to_tensor_array, preprocess_glyph

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".bmp", ".webp", ".tif", ".tiff"}


def seed_everything(seed: int = 42) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


def parse_label_folder(folder_name: str) -> Dict[str, str]:
    """Parse folder like 'DA - ද' into phonetic ('DA') and Sinhala ('ද')."""
    if " - " in folder_name:
        phonetic, sinhala = folder_name.split(" - ", 1)
        return {"folder": folder_name, "phonetic": phonetic.strip(), "sinhala": sinhala.strip()}
    return {"folder": folder_name, "phonetic": folder_name.strip(), "sinhala": folder_name.strip()}


def scan_dataset(data_dir: Path) -> Tuple[List[Tuple[Path, int]], List[Dict[str, object]], int]:
    """Discover all class folders and validate image readability."""
    if not data_dir.exists() or not data_dir.is_dir():
        raise FileNotFoundError(f"Dataset directory not found: {data_dir}")

    class_dirs = sorted([d for d in data_dir.iterdir() if d.is_dir()], key=lambda p: p.name)
    if not class_dirs:
        raise ValueError(f"No class subdirectories found in {data_dir}")

    samples: List[Tuple[Path, int]] = []
    labels: List[Dict[str, object]] = []
    corrupt_count = 0

    for idx, cls_dir in enumerate(class_dirs):
        meta = parse_label_folder(cls_dir.name)
        meta["index"] = idx
        valid_files = []
        for f in sorted(cls_dir.rglob("*")):
            if f.is_file() and f.suffix.lower() in IMAGE_EXTS:
                try:
                    with Image.open(f) as im:
                        im.verify()
                    valid_files.append(f)
                except Exception:
                    corrupt_count += 1
        meta["count"] = len(valid_files)
        labels.append(meta)
        for f in valid_files:
            samples.append((f, idx))

    return samples, labels, corrupt_count


def stratified_split(
    samples: List[Tuple[Path, int]],
    seed: int = 42,
    val_ratio: float = 0.15,
    test_ratio: float = 0.15,
) -> Tuple[List[Tuple[Path, int]], List[Tuple[Path, int]], List[Tuple[Path, int]]]:
    """Strict per-class stratified split BEFORE any augmentation to prevent leakage.

    Handles ultra-rare classes (2-3 images) gracefully:
      - n == 1: 1 train
      - n == 2: 1 train, 1 val (0 test)
      - n == 3: 1 train, 1 val, 1 test
      - n >= 4: ~70% train, ~15% val (>=1), ~15% test (>=1)
    """
    rng = random.Random(seed)
    by_class: Dict[int, List[Path]] = {}
    for path, label in samples:
        by_class.setdefault(label, []).append(path)

    train_items: List[Tuple[Path, int]] = []
    val_items: List[Tuple[Path, int]] = []
    test_items: List[Tuple[Path, int]] = []

    for label, paths in sorted(by_class.items()):
        paths = list(paths)
        rng.shuffle(paths)
        n = len(paths)
        if n == 1:
            n_val, n_test = 0, 0
        elif n == 2:
            n_val, n_test = 1, 0
        elif n == 3:
            n_val, n_test = 1, 1
        else:
            n_val = max(1, int(round(n * val_ratio)))
            n_test = max(1, int(round(n * test_ratio)))
            if n_val + n_test >= n:
                n_val = 1
                n_test = 1
        n_train = n - n_val - n_test

        train_items.extend((p, label) for p in paths[:n_train])
        val_items.extend((p, label) for p in paths[n_train : n_train + n_val])
        test_items.extend((p, label) for p in paths[n_train + n_val :])

    return train_items, val_items, test_items


class GlyphDataset(Dataset):
    """Preloads and caches preprocessed 64x64 grayscale PIL images for fast CPU/GPU training."""

    def __init__(
        self,
        items: List[Tuple[Path, int]],
        img_size: int = 64,
        augment: bool = False,
        repeat_factor: int = 1,
    ):
        self.img_size = img_size
        self.augment = EpigraphyAugment(img_size) if augment else None
        self.repeat_factor = max(1, repeat_factor)
        self.base_images: List[Tuple[Image.Image, int]] = [
            (preprocess_glyph(path, img_size=img_size), label) for path, label in items
        ]

    def __len__(self) -> int:
        return len(self.base_images) * self.repeat_factor

    def __getitem__(self, idx: int):
        img, label = self.base_images[idx % len(self.base_images)]
        if self.augment is not None:
            img = self.augment(img)
        arr = pil_to_tensor_array(img)
        return torch.from_numpy(arr), torch.tensor(label, dtype=torch.long)


def make_balanced_train_loader(
    dataset: GlyphDataset,
    batch_size: int = 32,
) -> DataLoader:
    """Use WeightedRandomSampler so rare classes (2-5 images) are sampled fairly each epoch."""
    base_labels = [lbl for _, lbl in dataset.base_images]
    counts = Counter(base_labels)
    # Inverse sqrt weighting prevents extreme oversampling of 2-sample classes while boosting recall
    class_w = {c: 1.0 / (cnt ** 0.7) for c, cnt in counts.items()}
    sample_weights = [class_w[lbl] for lbl in base_labels] * dataset.repeat_factor
    sampler = WeightedRandomSampler(
        weights=torch.tensor(sample_weights, dtype=torch.double),
        num_samples=len(dataset),
        replacement=True,
    )
    return DataLoader(dataset, batch_size=batch_size, sampler=sampler)


@torch.no_grad()
def evaluate_model(
    model: nn.Module,
    loader: DataLoader,
    device: torch.device,
) -> Dict[str, object]:
    model.eval()
    all_preds: List[int] = []
    all_top3_hits = 0
    all_targets: List[int] = []

    for x, y in loader:
        x = x.to(device)
        logits = model(x)
        preds = logits.argmax(dim=1).cpu().tolist()
        top3 = logits.topk(k=min(3, logits.shape[1]), dim=1).indices.cpu().tolist()
        targets = y.tolist()
        for t, t3 in zip(targets, top3):
            if t in t3:
                all_top3_hits += 1
        all_preds.extend(preds)
        all_targets.extend(targets)

    acc = accuracy_score(all_targets, all_preds)
    top3_acc = all_top3_hits / max(1, len(all_targets))
    macro_f1 = f1_score(all_targets, all_preds, average="macro", zero_division=0)
    weighted_f1 = f1_score(all_targets, all_preds, average="weighted", zero_division=0)
    return {
        "accuracy": float(acc),
        "top3_accuracy": float(top3_acc),
        "macro_f1": float(macro_f1),
        "weighted_f1": float(weighted_f1),
        "preds": all_preds,
        "targets": all_targets,
    }


def train_one_model(
    name: str,
    model: nn.Module,
    train_loader: DataLoader,
    val_loader: DataLoader,
    class_weights: torch.Tensor,
    device: torch.device,
    epochs: int,
    lr: float,
) -> Tuple[nn.Module, Dict[str, List[float]], Dict[str, float]]:
    model = model.to(device)
    criterion = nn.CrossEntropyLoss(weight=class_weights.to(device), label_smoothing=0.05)
    optimizer = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=epochs)

    history: Dict[str, List[float]] = {"train_loss": [], "val_acc": [], "val_macro_f1": []}
    best_score = (-1.0, -1.0)
    best_state = None
    start_time = time.perf_counter()

    for epoch in range(1, epochs + 1):
        model.train()
        running_loss = 0.0
        total_seen = 0
        for x, y in train_loader:
            x, y = x.to(device), y.to(device)
            optimizer.zero_grad()
            logits = model(x)
            loss = criterion(logits, y)
            loss.backward()
            optimizer.step()
            running_loss += float(loss.item()) * x.size(0)
            total_seen += x.size(0)
        scheduler.step()

        avg_loss = running_loss / max(1, total_seen)
        val_metrics = evaluate_model(model, val_loader, device)
        history["train_loss"].append(avg_loss)
        history["val_acc"].append(val_metrics["accuracy"])
        history["val_macro_f1"].append(val_metrics["macro_f1"])

        score = (val_metrics["macro_f1"], val_metrics["accuracy"])
        if score > best_score:
            best_score = score
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}

        if epoch == 1 or epoch % 5 == 0 or epoch == epochs:
            print(
                f"[{name}] Epoch {epoch:02d}/{epochs} | "
                f"loss={avg_loss:.4f} | val_acc={val_metrics['accuracy']*100:.1f}% | "
                f"val_macro_f1={val_metrics['macro_f1']*100:.1f}%"
            )

    elapsed = time.perf_counter() - start_time
    if best_state is not None:
        model.load_state_dict(best_state)
    return model, history, {"train_seconds": elapsed, "best_val_macro_f1": best_score[0], "best_val_acc": best_score[1]}


def save_class_distribution_plot(labels: List[Dict[str, object]], out_path: Path) -> None:
    names = [f"{m['phonetic']} ({m['count']})" for m in labels]
    counts = [int(m["count"]) for m in labels]
    colors = ["#b91c1c" if c < 10 else "#d97706" if c < 20 else "#880404" for c in counts]

    fig, ax = plt.subplots(figsize=(12, 5.5))
    ax.bar(range(len(names)), counts, color=colors)
    ax.axhline(10, color="#b91c1c", linestyle="--", linewidth=1, label="Low-sample threshold (<10)")
    ax.set_xticks(range(len(names)))
    ax.set_xticklabels(names, rotation=55, ha="right", fontsize=8)
    ax.set_ylabel("Image Count")
    ax.set_title(f"Brahmi Character Dataset — Class Distribution ({len(labels)} Classes, {sum(counts)} Images)")
    ax.legend()
    plt.tight_layout()
    fig.savefig(out_path, dpi=150)
    plt.close(fig)


def save_augmentation_preview(train_items: List[Tuple[Path, int]], labels: List[Dict[str, object]], img_size: int, out_path: Path) -> None:
    aug = EpigraphyAugment(img_size)
    # Pick 5 distinct classes for a diverse visual preview
    seen_cls = set()
    chosen: List[Tuple[Path, int]] = []
    for item in train_items:
        if item[1] not in seen_cls:
            seen_cls.add(item[1])
            chosen.append(item)
        if len(chosen) == 5:
            break
    fig, axes = plt.subplots(len(chosen), 5, figsize=(9, 9))
    for row, (path, label_idx) in enumerate(chosen):
        pre = preprocess_glyph(path, img_size=img_size)
        axes[row, 0].imshow(pre, cmap="gray", vmin=0, vmax=255)
        axes[row, 0].set_title(f"{labels[label_idx]['phonetic']} (clean)", fontsize=8)
        axes[row, 0].axis("off")
        for col in range(1, 5):
            axes[row, col].imshow(aug(pre), cmap="gray", vmin=0, vmax=255)
            axes[row, col].set_title(f"aug {col}", fontsize=8)
            axes[row, col].axis("off")
    fig.suptitle("Aspect-Preserving Preprocessing & Epigraphy Augmentation Samples", fontsize=11)
    plt.tight_layout()
    fig.savefig(out_path, dpi=150)
    plt.close(fig)


def save_training_curves(histories: Dict[str, Dict[str, List[float]]], out_path: Path) -> None:
    fig, (ax1, ax2) = plt.subplots(1, 2, figsize=(11, 4.3))
    palette = {"CompactCNN": "#880404", "MobileNetV3": "#1d4ed8"}
    for name, hist in histories.items():
        epochs = range(1, len(hist["train_loss"]) + 1)
        color = palette.get(name, "#333333")
        ax1.plot(epochs, hist["train_loss"], label=name, color=color, linewidth=2)
        ax2.plot(epochs, [v * 100 for v in hist["val_macro_f1"]], label=f"{name} Macro F1", color=color, linewidth=2)
        ax2.plot(epochs, [v * 100 for v in hist["val_acc"]], label=f"{name} Acc", color=color, linestyle="--", alpha=0.65)
    ax1.set_title("Training Loss")
    ax1.set_xlabel("Epoch")
    ax1.set_ylabel("Loss")
    ax1.legend()
    ax1.grid(alpha=0.25)

    ax2.set_title("Validation Accuracy & Macro F1 (%)")
    ax2.set_xlabel("Epoch")
    ax2.set_ylabel("Score (%)")
    ax2.legend(fontsize=8)
    ax2.grid(alpha=0.25)
    plt.tight_layout()
    fig.savefig(out_path, dpi=150)
    plt.close(fig)


def save_confusion_matrix_plot(
    targets: List[int],
    preds: List[int],
    labels: List[Dict[str, object]],
    title: str,
    out_path: Path,
) -> None:
    all_idx = list(range(len(labels)))
    cm = confusion_matrix(targets, preds, labels=all_idx)
    tick_names = [f"{m['index']}:{m['phonetic']}" for m in labels]

    fig, ax = plt.subplots(figsize=(11, 9.5))
    im = ax.imshow(cm, cmap="Reds")
    fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    ax.set_xticks(all_idx)
    ax.set_yticks(all_idx)
    ax.set_xticklabels(tick_names, rotation=60, ha="right", fontsize=7)
    ax.set_yticklabels(tick_names, fontsize=7)
    ax.set_xlabel("Predicted Class")
    ax.set_ylabel("True Class")
    ax.set_title(title)

    max_val = cm.max() if cm.size else 1
    for i in range(cm.shape[0]):
        for j in range(cm.shape[1]):
            if cm[i, j] > 0:
                ax.text(
                    j,
                    i,
                    str(cm[i, j]),
                    ha="center",
                    va="center",
                    fontsize=6.5,
                    color="white" if cm[i, j] > max_val * 0.5 else "#111111",
                )
    plt.tight_layout()
    fig.savefig(out_path, dpi=150)
    plt.close(fig)


def export_and_verify_onnx(model: nn.Module, img_size: int, onnx_path: Path) -> Dict[str, float]:
    model_cpu = model.to("cpu").eval()
    dummy = torch.randn(1, 1, img_size, img_size, dtype=torch.float32)

    torch.onnx.export(
        model_cpu,
        dummy,
        str(onnx_path),
        input_names=["input"],
        output_names=["logits"],
        dynamic_axes={"input": {0: "batch"}, "logits": {0: "batch"}},
        opset_version=17,
        dynamo=False,
    )

    with torch.no_grad():
        torch_out = model_cpu(dummy).numpy()

    session = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    # Warm up + benchmark latency
    _ = session.run(["logits"], {"input": dummy.numpy()})
    t0 = time.perf_counter()
    runs = 20
    for _ in range(runs):
        ort_out = session.run(["logits"], {"input": dummy.numpy()})[0]
    latency_ms = ((time.perf_counter() - t0) / runs) * 1000.0
    max_diff = float(np.max(np.abs(torch_out - ort_out)))
    size_mb = onnx_path.stat().st_size / (1024 * 1024)
    return {"max_abs_diff": max_diff, "latency_ms": latency_ms, "size_mb": size_mb}


def main() -> None:
    parser = argparse.ArgumentParser(description="Train and compare Brahmi CNN vs MobileNetV3 and export ONNX.")
    parser.add_argument("--data-dir", type=str, required=True, help="Path to folder containing per-character subfolders.")
    parser.add_argument("--out-dir", type=str, default="ml/artifacts", help="Directory to save models, charts, and metrics.")
    parser.add_argument("--img-size", type=int, default=64)
    parser.add_argument("--epochs", type=int, default=25)
    parser.add_argument("--batch-size", type=int, default=32)
    parser.add_argument("--repeat-factor", type=int, default=4, help="Augmented passes over train split per epoch.")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    seed_everything(args.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f"Device: {device} | Image size: {args.img_size}x{args.img_size} | Epochs: {args.epochs}")
    samples, labels, corrupt_count = scan_dataset(Path(args.data_dir))
    num_classes = len(labels)
    print(f"Found {len(samples)} valid images across {num_classes} classes (corrupt skipped: {corrupt_count}).")

    # Strict stratified split BEFORE any augmentation
    train_items, val_items, test_items = stratified_split(samples, seed=args.seed)
    print(f"Split -> Train: {len(train_items)} | Val: {len(val_items)} | Test: {len(test_items)}")

    # Save EDA plots
    save_class_distribution_plot(labels, out_dir / "class_distribution.png")
    save_augmentation_preview(train_items, labels, args.img_size, out_dir / "sample_preprocessed_augmented.png")

    # Build datasets
    train_ds = GlyphDataset(train_items, img_size=args.img_size, augment=True, repeat_factor=args.repeat_factor)
    val_ds = GlyphDataset(val_items, img_size=args.img_size, augment=False)
    test_ds = GlyphDataset(test_items, img_size=args.img_size, augment=False)

    train_loader = make_balanced_train_loader(train_ds, batch_size=args.batch_size)
    val_loader = DataLoader(val_ds, batch_size=args.batch_size, shuffle=False)
    test_loader = DataLoader(test_ds, batch_size=args.batch_size, shuffle=False)

    # Smooth inverse-sqrt class weights computed strictly from TRAIN split
    train_counts = Counter(lbl for _, lbl in train_items)
    weights = torch.tensor(
        [1.0 / (max(1, train_counts[i]) ** 0.5) for i in range(num_classes)],
        dtype=torch.float32,
    )
    weights = weights / weights.mean()

    candidates = [
        ("CompactCNN", BrahmiCompactCNN(num_classes), 1.5e-3),
        ("MobileNetV3", BrahmiMobileNetV3(num_classes, pretrained=True), 8e-4),
    ]

    trained_models: Dict[str, nn.Module] = {}
    histories: Dict[str, Dict[str, List[float]]] = {}
    summary: Dict[str, object] = {
        "device": str(device),
        "img_size": args.img_size,
        "num_classes": num_classes,
        "total_images": len(samples),
        "corrupt_images": corrupt_count,
        "split": {"train": len(train_items), "val": len(val_items), "test": len(test_items)},
        "models": {},
    }

    for name, model, lr in candidates:
        print(f"\n--- Training {name} ---")
        trained, hist, train_info = train_one_model(
            name=name,
            model=model,
            train_loader=train_loader,
            val_loader=val_loader,
            class_weights=weights,
            device=device,
            epochs=args.epochs,
            lr=lr,
        )
        val_eval = evaluate_model(trained, val_loader, device)
        test_eval = evaluate_model(trained, test_loader, device)
        param_count = sum(p.numel() for p in trained.parameters())

        print(
            f"[{name}] FINAL -> Val Acc={val_eval['accuracy']*100:.1f}%, Val Macro-F1={val_eval['macro_f1']*100:.1f}% | "
            f"Test Acc={test_eval['accuracy']*100:.1f}%, Test Top3={test_eval['top3_accuracy']*100:.1f}%, "
            f"Test Macro-F1={test_eval['macro_f1']*100:.1f}% ({train_info['train_seconds']:.1f}s)"
        )

        trained_models[name] = trained
        histories[name] = hist
        summary["models"][name] = {
            "params": int(param_count),
            "train_seconds": round(train_info["train_seconds"], 2),
            "val": {k: round(float(val_eval[k]), 4) for k in ("accuracy", "top3_accuracy", "macro_f1", "weighted_f1")},
            "test": {k: round(float(test_eval[k]), 4) for k in ("accuracy", "top3_accuracy", "macro_f1", "weighted_f1")},
            "test_preds": test_eval["preds"],
            "test_targets": test_eval["targets"],
        }

    save_training_curves(histories, out_dir / "training_curves.png")

    # Select winning model strictly on Validation Macro-F1 (tie-breaker: Validation Accuracy)
    best_name = max(
        summary["models"].keys(),
        key=lambda m: (summary["models"][m]["val"]["macro_f1"], summary["models"][m]["val"]["accuracy"]),
    )
    best_model = trained_models[best_name]
    best_info = summary["models"][best_name]
    print(f"\n=== Selected Best Model: {best_name} ===")

    # Save confusion matrix on Test split (plus combined Val+Test report)
    save_confusion_matrix_plot(
        best_info["test_targets"],
        best_info["test_preds"],
        labels,
        f"Test Confusion Matrix — {best_name} (Acc={best_info['test']['accuracy']*100:.1f}%, Macro-F1={best_info['test']['macro_f1']*100:.1f}%)",
        out_dir / "confusion_matrix_best.png",
    )

    present_test_classes = sorted(set(best_info["test_targets"]))
    cls_report = classification_report(
        best_info["test_targets"],
        best_info["test_preds"],
        labels=present_test_classes,
        target_names=[f"{labels[i]['folder']}" for i in present_test_classes],
        zero_division=0,
    )
    (out_dir / "classification_report.txt").write_text(cls_report, encoding="utf-8")

    # Save PyTorch weights + export ONNX + verify numerical parity
    torch.save(best_model.state_dict(), out_dir / "brahmi_classifier_best.pt")
    onnx_path = out_dir / "brahmi_classifier.onnx"
    onnx_stats = export_and_verify_onnx(best_model, args.img_size, onnx_path)
    print(
        f"ONNX Export Verified -> {onnx_path} "
        f"(size={onnx_stats['size_mb']:.2f} MB, latency={onnx_stats['latency_ms']:.2f} ms/img, max_diff={onnx_stats['max_abs_diff']:.2e})"
    )

    # Strip raw pred arrays from saved JSON summary for clean readability
    for m_data in summary["models"].values():
        m_data.pop("test_preds", None)
        m_data.pop("test_targets", None)

    summary["best_model"] = best_name
    summary["onnx"] = {k: round(float(v), 6) for k, v in onnx_stats.items()}

    (out_dir / "labels.json").write_text(json.dumps(labels, ensure_ascii=False, indent=2), encoding="utf-8")
    (out_dir / "metrics_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"All artifacts saved to {out_dir.resolve()}")


if __name__ == "__main__":
    main()
