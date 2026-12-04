"""Turns an uploaded picture into the small, safe image we store.

Whatever arrives is decoded and drawn again from its pixels, so metadata (including GPS
locations), embedded scripts and anything hidden after the image data never reach other people.
"""

from io import BytesIO

from django.core.exceptions import ValidationError
from PIL import Image, ImageOps, UnidentifiedImageError

AVATAR_SIZE = 256
MAX_UPLOAD_BYTES = 2 * 1024 * 1024
# Decoding a huge canvas can exhaust memory even when the file is small.
MAX_PIXELS = 25_000_000
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
CONTENT_TYPE = "image/webp"


class InvalidAvatar(ValidationError):
    pass


def process_avatar(upload) -> bytes:
    """Validates an uploaded file and returns a 256 x 256 WebP. Raises InvalidAvatar."""
    if upload.size > MAX_UPLOAD_BYTES:
        raise InvalidAvatar("That picture is larger than 2 MB. Choose a smaller one.")
    try:
        with Image.open(upload) as image:
            if image.format not in ALLOWED_FORMATS:
                raise InvalidAvatar("Use a JPEG, PNG or WebP picture.")
            width, height = image.size
            if width * height > MAX_PIXELS:
                raise InvalidAvatar("That picture is too large. Choose one under 25 megapixels.")
            image.seek(0)  # animated files: use the first frame
            picture = ImageOps.exif_transpose(image)  # honour the camera's rotation
            picture = ImageOps.fit(picture.convert("RGBA"), (AVATAR_SIZE, AVATAR_SIZE))
    except InvalidAvatar:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise InvalidAvatar("We couldn't read that picture. Try a different file.") from None

    out = BytesIO()
    picture.save(out, "WEBP", quality=85)
    return out.getvalue()
