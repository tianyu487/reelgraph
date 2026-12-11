"""
The colour-blindness view of badColour.png for chapter 8 of the tour: deuteranopia at full severity,
Machado, Oliveira & Fernandes (2009), applied in linear RGB. Writes ../images/badColour-deutan.png.
"""
import os
import numpy as np
from PIL import Image

here = os.path.dirname(os.path.abspath(__file__))
M = np.array([[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]])
img = np.asarray(Image.open(os.path.join(here, '../images/badColour.png')).convert('RGB')).astype(float) / 255
lin = np.where(img <= 0.04045, img / 12.92, ((img + 0.055) / 1.055) ** 2.4)
sim = np.clip(lin @ M.T, 0, 1)
srgb = np.where(sim <= 0.0031308, sim * 12.92, 1.055 * sim ** (1 / 2.4) - 0.055)
Image.fromarray(np.round(srgb * 255).astype(np.uint8)).save(os.path.join(here, '../images/badColour-deutan.png'))
