"""Test images for tests/diagram-image.test.ts: every pixel value is a known function of its position.

Run: python3 make.py (numpy, Pillow, tifffile). The files are committed.
"""
import numpy as np
import tifffile
from PIL import Image

H, W = 48, 64
y, x = np.mgrid[0:H, 0:W]

# 16-bit gray, ImageJ calibration 0.5 µm/pixel: value = 100 x + y
gray = (100 * x + y).astype(np.uint16)
tifffile.imwrite('gray16.tif', gray, imagej=True, resolution=(1 / 0.5, 1 / 0.5), metadata={'unit': 'um'})
# the same values, big-endian, no calibration
tifffile.imwrite('gray16-be.tif', gray, byteorder='>')
# a second channel: value = 50 y
tifffile.imwrite('second16.tif', (50 * y).astype(np.uint16), imagej=True, resolution=(2, 2), metadata={'unit': 'um'})
# 32-bit float: value = x / 10
tifffile.imwrite('float32.tif', (x / 10).astype(np.float32))
# 8-bit RGB PNG: (4 x, 5 y, 200)
rgb = np.stack([4 * x, 5 * y, np.full_like(x, 200)], -1).astype(np.uint8)
Image.fromarray(rgb, 'RGB').save('rgb.png')
# 16-bit gray PNG: value = 1000 x
Image.fromarray((1000 * x).astype(np.uint16)).save('gray16.png')
# JPEG (lossy: only its size and rough colours are tested)
Image.fromarray(rgb, 'RGB').save('rgb.jpg', quality=95)
