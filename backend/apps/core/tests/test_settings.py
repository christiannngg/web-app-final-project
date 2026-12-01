from django.views.debug import get_default_exception_reporter_filter


def test_debug_pages_never_show_a_database_url():
    shown = get_default_exception_reporter_filter().get_safe_settings()

    assert not [name for name, value in shown.items() if "postgres://" in str(value)]
    assert "postgresql://" not in str(shown)
