"""Candidate PyTorch models for Brahmi character classification.

Both models share the exact same input signature: (N, 1, 64, 64) float32 tensor in [0, 1],
so whichever model wins can be exported to ONNX with an identical serving interface.
"""

from __future__ import annotations

import torch
import torch.nn as nn
from torchvision import models


class BrahmiCompactCNN(nn.Module):
    """Lightweight 4-block CNN tailored for 64x64 binary/grayscale glyphs (~420K params)."""

    def __init__(self, num_classes: int):
        super().__init__()
        self.features = nn.Sequential(
            # 64 -> 32
            nn.Conv2d(1, 32, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(32),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            # 32 -> 16
            nn.Conv2d(32, 64, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(64),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            # 16 -> 8
            nn.Conv2d(64, 128, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(128),
            nn.ReLU(inplace=True),
            nn.MaxPool2d(2),
            # 8 -> 4
            nn.Conv2d(128, 256, kernel_size=3, padding=1, bias=False),
            nn.BatchNorm2d(256),
            nn.ReLU(inplace=True),
            nn.AdaptiveAvgPool2d(1),
        )
        self.classifier = nn.Sequential(
            nn.Flatten(),
            nn.Dropout(0.35),
            nn.Linear(256, num_classes),
        )

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        return self.classifier(self.features(x))


class BrahmiMobileNetV3(nn.Module):
    """Transfer-learning MobileNetV3-Small accepting (N, 1, H, W) grayscale input."""

    def __init__(self, num_classes: int, pretrained: bool = True):
        super().__init__()
        weights = models.MobileNet_V3_Small_Weights.DEFAULT if pretrained else None
        backbone = models.mobilenet_v3_small(weights=weights)
        in_features = backbone.classifier[-1].in_features
        backbone.classifier[-1] = nn.Linear(in_features, num_classes)
        self.backbone = backbone

        # Register ImageNet normalization buffers for ONNX-safe preprocessing
        self.register_buffer("mean", torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1))

    def forward(self, x: torch.Tensor) -> torch.Tensor:
        # Repeat 1-channel glyph to 3 channels and normalize for ImageNet backbone
        x3 = x.repeat(1, 3, 1, 1)
        x3 = (x3 - self.mean) / self.std
        return self.backbone(x3)
