from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.avatars import AVATAR_SIZE, MAX_UPLOAD_BYTES
from apps.accounts.models import Profile, User
from conftest import BROWSER_HEADERS, PASSWORD

pytestmark = pytest.mark.django_db

ME = "/api/me/"
AVATAR = "/api/me/avatar/"
PASSWORD_URL = "/api/me/password/"
COOKIE = "flashcards_refresh"
NEW_PASSWORD = "a-brand-new-passphrase-42"


def signed_in(user) -> APIClient:
    return APIClient(headers={"Authorization": f"Bearer {AccessToken.for_user(user)}"})


def picture(fmt="PNG", size=(600, 400), color=(200, 30, 30), **save_options) -> bytes:
    out = BytesIO()
    Image.new("RGB", size, color).save(out, fmt, **save_options)
    return out.getvalue()


def upload(client, data: bytes, name="me.png", content_type="image/png"):
    return client.put(
        AVATAR, {"avatar": SimpleUploadedFile(name, data, content_type)}, format="multipart"
    )


# --- reading and editing the profile -------------------------------------------------------


def test_visitors_cannot_read_or_change_a_profile():
    anonymous = APIClient()
    assert anonymous.get(ME).status_code == 401
    assert anonymous.patch(ME, {"display_name": "x"}, format="json").status_code == 401


def test_a_new_account_has_sensible_defaults(user):
    res = signed_in(user).get(ME)

    assert res.status_code == 200
    assert res.data == {
        "id": user.id,
        "email": "learner@example.com",
        "is_staff": False,
        "display_name": "",
        "timezone": "UTC",
        "daily_goal": 20,
        "reminder_enabled": False,
        "reminder_hour": 18,
        "avatar_url": None,
        "avatar_alt": "Profile picture of learner",
    }


def test_accounts_made_before_profiles_existed_get_one_on_first_use(user):
    assert not Profile.objects.filter(user=user).exists()

    signed_in(user).get(ME)

    assert Profile.objects.filter(user=user).count() == 1


def test_settings_can_be_changed_one_at_a_time_or_together(user):
    client = signed_in(user)

    res = client.patch(ME, {"display_name": "  Ana   María "}, format="json")
    assert res.status_code == 200
    assert res.data["display_name"] == "Ana María"
    assert res.data["daily_goal"] == 20

    res = client.patch(ME, {"timezone": "America/Los_Angeles", "daily_goal": 35}, format="json")
    assert (res.data["timezone"], res.data["daily_goal"]) == ("America/Los_Angeles", 35)
    assert client.get(ME).data["display_name"] == "Ana María"


def test_a_display_name_can_be_cleared(user):
    client = signed_in(user)
    client.patch(ME, {"display_name": "Ana"}, format="json")

    res = client.patch(ME, {"display_name": ""}, format="json")

    assert res.data["display_name"] == ""
    assert res.data["avatar_alt"] == "Profile picture of learner"


@pytest.mark.parametrize(
    ("body", "field"),
    [
        ({"display_name": "x" * 51}, "display_name"),
        ({"display_name": "bad\x07name"}, "display_name"),
        ({"daily_goal": 0}, "daily_goal"),
        ({"daily_goal": 501}, "daily_goal"),
        ({"daily_goal": "lots"}, "daily_goal"),
        ({"daily_goal": 2.5}, "daily_goal"),
        ({"timezone": "Mars/Olympus_Mons"}, "timezone"),
        ({"timezone": ""}, "timezone"),
    ],
)
def test_invalid_settings_are_refused_with_the_field_named(user, body, field):
    res = signed_in(user).patch(ME, body, format="json")

    assert res.status_code == 400
    assert field in res.data["error"]["fields"]
    assert signed_in(user).get(ME).data["daily_goal"] == 20


@pytest.mark.parametrize("goal", [1, 500])
def test_the_goal_limits_are_inclusive(user, goal):
    res = signed_in(user).patch(ME, {"daily_goal": goal}, format="json")

    assert res.status_code == 200
    assert res.data["daily_goal"] == goal


def test_email_and_role_cannot_be_changed_here(user):
    res = signed_in(user).patch(
        ME,
        {"email": "other@example.com", "is_staff": True, "is_superuser": True, "id": 99},
        format="json",
    )

    assert res.status_code == 200
    user.refresh_from_db()
    assert (user.email, user.is_staff, user.is_superuser) == ("learner@example.com", False, False)


def test_people_only_ever_edit_their_own_profile(user):
    other = User.objects.create_user("other@example.com", PASSWORD)
    signed_in(other).patch(ME, {"display_name": "Other"}, format="json")

    res = signed_in(user).patch(ME, {"display_name": "Me"}, format="json")

    assert res.data["display_name"] == "Me"
    assert signed_in(other).get(ME).data["display_name"] == "Other"


# --- registration saves the browser's timezone ------------------------------------------------


def register(browser, **extra):
    return browser.post(
        "/api/auth/register/", {"email": "new@example.com", "password": PASSWORD, **extra}
    )


def test_registering_saves_the_timezone_the_browser_reported(browser):
    res = register(browser, timezone="Asia/Tokyo")

    assert res.status_code == 201
    assert res.data["user"]["timezone"] == "Asia/Tokyo"
    assert res.data["user"]["daily_goal"] == 20


@pytest.mark.parametrize("sent", [{}, {"timezone": "Not/AZone"}])
def test_a_missing_or_unknown_timezone_never_blocks_signing_up(browser, sent):
    res = register(browser, **sent)

    assert res.status_code == 201
    assert res.data["user"]["timezone"] == "UTC"


def test_login_returns_the_same_user_shape(browser, user):
    res = browser.post("/api/auth/login/", {"email": user.email, "password": PASSWORD})

    assert set(res.data["user"]) == set(signed_in(user).get(ME).data)


# --- avatars ------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("fmt", "content_type"), [("PNG", "image/png"), ("JPEG", "image/jpeg"), ("WEBP", "image/webp")]
)
def test_an_uploaded_picture_becomes_a_square_256px_webp(user, fmt, content_type):
    client = signed_in(user)

    res = upload(client, picture(fmt), content_type=content_type)

    assert res.status_code == 200
    assert res.data["avatar_url"].startswith("/api/me/avatar/?v=")
    served = client.get(AVATAR)
    assert served.status_code == 200
    assert served["Content-Type"] == "image/webp"
    assert served["X-Content-Type-Options"] == "nosniff"
    image = Image.open(BytesIO(served.content))
    assert (image.format, image.size) == ("WEBP", (AVATAR_SIZE, AVATAR_SIZE))


@pytest.mark.parametrize("accept", ["image/*", "image/webp", "*/*", "text/html"])
def test_the_picture_is_served_whatever_the_browser_says_it_accepts(user, accept):
    client = signed_in(user)
    upload(client, picture())

    res = client.get(AVATAR, headers={"Accept": accept})

    assert res.status_code == 200
    assert res["Content-Type"] == "image/webp"


def test_the_filename_and_claimed_type_do_not_matter_only_the_pixels(user):
    res = upload(signed_in(user), picture("PNG"), name="holiday.exe", content_type="text/html")

    assert res.status_code == 200


def test_metadata_such_as_gps_location_is_removed(user):
    original = Image.new("RGB", (300, 300), (10, 120, 200))
    exif = Image.Exif()
    exif[0x010E] = "SECRET-DESCRIPTION"
    out = BytesIO()
    original.save(out, "JPEG", exif=exif)
    assert b"SECRET-DESCRIPTION" in out.getvalue()
    client = signed_in(user)

    upload(client, out.getvalue(), content_type="image/jpeg")

    stored = client.get(AVATAR).content
    assert b"SECRET-DESCRIPTION" not in stored
    assert not Image.open(BytesIO(stored)).getexif()


def test_a_camera_rotation_is_applied(user):
    exif = Image.Exif()
    exif[0x0112] = 6  # "rotate 90 degrees to view"
    data = BytesIO()
    image = Image.new("RGB", (200, 200), (255, 255, 255))
    image.paste((255, 0, 0), (0, 0, 100, 200))  # the left half is red
    image.save(data, "JPEG", exif=exif, quality=95)
    client = signed_in(user)

    upload(client, data.getvalue(), content_type="image/jpeg")

    rotated = Image.open(BytesIO(client.get(AVATAR).content)).convert("RGB")
    top, bottom = rotated.getpixel((128, 20)), rotated.getpixel((128, 235))
    assert top[0] > 200 > top[1]  # the red half is now at the top
    assert bottom[1] > 200  # and the white half at the bottom


def test_only_the_first_frame_of_an_animation_is_used(user):
    frames = [Image.new("RGB", (64, 64), c) for c in ((255, 0, 0), (0, 255, 0))]
    out = BytesIO()
    frames[0].save(
        out, "WEBP", save_all=True, append_images=frames[1:], duration=100, lossless=True
    )
    client = signed_in(user)

    assert upload(client, out.getvalue(), content_type="image/webp").status_code == 200

    stored = Image.open(BytesIO(client.get(AVATAR).content))
    assert getattr(stored, "n_frames", 1) == 1
    assert stored.convert("RGB").getpixel((10, 10))[0] > 200


@pytest.mark.parametrize(
    ("data", "message"),
    [
        (b"<html><script>alert(1)</script></html>", "couldn't read"),
        (b"", "couldn't read"),
        (b"GIF89a" + b"\x00" * 40, "couldn't read"),
        (picture("GIF"), "JPEG, PNG or WebP"),
        (picture("BMP"), "JPEG, PNG or WebP"),
    ],
)
def test_files_that_are_not_allowed_pictures_are_refused(user, data, message):
    client = signed_in(user)

    res = upload(client, data)

    assert res.status_code == 400
    assert message in res.data["error"]["fields"]["avatar"][0]
    assert client.get(AVATAR).status_code == 404  # nothing was saved


def test_a_picture_over_2mb_is_refused(user):
    big = picture("PNG", size=(1200, 1200)) + b"\x00" * MAX_UPLOAD_BYTES

    res = upload(signed_in(user), big)

    assert res.status_code == 400
    assert "2 MB" in res.data["error"]["fields"]["avatar"][0]


def test_a_picture_with_a_gigantic_canvas_is_refused_before_it_is_decoded(user):
    # A few KB on disk, 36 million pixels: the kind of file that exhausts memory when decoded.
    out = BytesIO()
    Image.new("1", (6000, 6000)).save(out, "PNG")
    assert len(out.getvalue()) < MAX_UPLOAD_BYTES

    res = upload(signed_in(user), out.getvalue())

    assert res.status_code == 400
    assert "too large" in res.data["error"]["fields"]["avatar"][0]


def test_a_request_without_a_file_is_refused(user):
    client = signed_in(user)

    assert client.put(AVATAR, {"other": "x"}, format="multipart").status_code == 400
    assert client.put(AVATAR, {"avatar": "not a file"}, format="multipart").status_code == 400


def test_a_new_upload_replaces_the_old_one(user):
    client = signed_in(user)
    upload(client, picture(color=(255, 0, 0)))
    upload(client, picture(color=(0, 0, 255)))

    pixel = Image.open(BytesIO(client.get(AVATAR).content)).convert("RGB").getpixel((128, 128))

    assert pixel[2] > 200 > pixel[0]


def test_removing_the_picture(user):
    client = signed_in(user)
    upload(client, picture())

    res = client.delete(AVATAR)

    assert res.status_code == 200
    assert res.data["avatar_url"] is None
    assert client.get(AVATAR).status_code == 404
    assert client.delete(AVATAR).status_code == 200  # removing nothing is not an error


def test_visitors_cannot_see_or_change_pictures():
    anonymous = APIClient()
    assert anonymous.get(AVATAR).status_code == 401
    assert anonymous.put(AVATAR, {}, format="multipart").status_code == 401
    assert anonymous.delete(AVATAR).status_code == 401


def test_each_person_only_ever_gets_their_own_picture(user):
    other = User.objects.create_user("other@example.com", PASSWORD)
    upload(signed_in(user), picture(color=(255, 0, 0)))

    assert signed_in(other).get(AVATAR).status_code == 404  # not user's picture


def test_json_is_not_accepted_as_an_upload(user):
    res = signed_in(user).put(AVATAR, {"avatar": "x"}, format="json")

    assert res.status_code == 415


# --- changing the password ----------------------------------------------------------------------


def change(client, current=PASSWORD, new=NEW_PASSWORD):
    return client.post(PASSWORD_URL, {"current_password": current, "new_password": new})


@pytest.fixture
def device(user):
    """A signed-in browser: access token plus the refresh cookie, as after a real login."""
    client = APIClient(headers=BROWSER_HEADERS)
    res = client.post("/api/auth/login/", {"email": user.email, "password": PASSWORD})
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
    return client


def test_changing_the_password_works_and_keeps_this_device_signed_in(device, user):
    res = change(device)

    assert res.status_code == 200
    assert res.data["user"]["email"] == user.email
    user.refresh_from_db()
    assert user.check_password(NEW_PASSWORD)
    assert user.password.startswith("argon2$argon2id$")
    # The response carries a working session: a new access token and a new cookie.
    fresh = APIClient(headers={"Authorization": f"Bearer {res.data['access']}"})
    assert fresh.get(ME).status_code == 200
    assert res.cookies[COOKIE].value
    assert device.post("/api/auth/refresh/").status_code == 200


def test_the_old_password_stops_working_and_the_new_one_works(device, user):
    change(device)
    browser = APIClient(headers=BROWSER_HEADERS)

    assert (
        browser.post("/api/auth/login/", {"email": user.email, "password": PASSWORD}).status_code
        == 401
    )
    assert (
        browser.post(
            "/api/auth/login/", {"email": user.email, "password": NEW_PASSWORD}
        ).status_code
        == 200
    )


def test_other_devices_are_signed_out(device, user):
    other = APIClient(headers=BROWSER_HEADERS)
    login = other.post("/api/auth/login/", {"email": user.email, "password": PASSWORD})
    other.credentials(HTTP_AUTHORIZATION=f"Bearer {login.data['access']}")
    assert other.get(ME).status_code == 200

    change(device)

    assert other.get(ME).status_code == 401  # its access token is no longer valid
    assert other.post("/api/auth/refresh/").status_code == 401  # nor is its refresh cookie


def test_the_previous_access_token_stops_working(user):
    old = AccessToken.for_user(user)
    browser = APIClient(headers={**BROWSER_HEADERS, "Authorization": f"Bearer {old}"})

    assert change(browser).status_code == 200

    assert APIClient(headers={"Authorization": f"Bearer {old}"}).get(ME).status_code == 401


def test_the_current_password_must_be_right(device, user):
    res = change(device, current="not-my-password-123")

    assert res.status_code == 400
    assert res.data["error"]["fields"]["current_password"] == ["That isn't your current password."]
    user.refresh_from_db()
    assert user.check_password(PASSWORD)


@pytest.mark.parametrize("new", ["short", "password1234", "1234567890123", "learner@example.com"])
def test_weak_new_passwords_are_refused(device, user, new):
    res = change(device, new=new)

    assert res.status_code == 400
    assert "new_password" in res.data["error"]["fields"]
    user.refresh_from_db()
    assert user.check_password(PASSWORD)


def test_the_new_password_must_differ_from_the_current_one(device):
    res = change(device, new=PASSWORD)

    assert res.status_code == 400
    assert "different" in res.data["error"]["fields"]["new_password"][0]


def test_both_fields_are_required(device):
    res = device.post(PASSWORD_URL, {})

    assert res.status_code == 400
    assert set(res.data["error"]["fields"]) == {"current_password", "new_password"}


def test_visitors_cannot_change_a_password():
    assert APIClient(headers=BROWSER_HEADERS).post(PASSWORD_URL, {}).status_code == 401


def test_requests_that_did_not_come_from_the_app_are_refused(user):
    client = signed_in(user)  # a valid token but no Origin / X-Requested-With header

    assert change(client).status_code == 403
    user.refresh_from_db()
    assert user.check_password(PASSWORD)


def test_guessing_the_current_password_is_rate_limited(device):
    statuses = [change(device, current=f"wrong-guess-{n}").status_code for n in range(7)]

    assert statuses[:5] == [400] * 5
    assert statuses[5:] == [429, 429]


def test_reminders_are_off_by_default_and_can_be_set(user):
    client = signed_in(user)
    assert client.get(ME).data["reminder_enabled"] is False

    res = client.patch(ME, {"reminder_enabled": True, "reminder_hour": 7}, format="json")

    assert res.status_code == 200
    assert (res.data["reminder_enabled"], res.data["reminder_hour"]) == (True, 7)
    profile = Profile.objects.get(user=user)
    assert (profile.reminder_enabled, profile.reminder_hour) == (True, 7)


@pytest.mark.parametrize("hour", [-1, 24, "noon", 7.5])
def test_a_reminder_hour_must_be_a_whole_hour_of_the_day(user, hour):
    res = signed_in(user).patch(ME, {"reminder_hour": hour}, format="json")

    assert res.status_code == 400
    assert "reminder_hour" in res.data["error"]["fields"]


def test_the_last_reminder_date_cannot_be_set_by_the_client(user):
    res = signed_in(user).patch(ME, {"last_reminder_on": "2020-01-01"}, format="json")

    assert res.status_code == 200
    assert Profile.objects.get(user=user).last_reminder_on is None
