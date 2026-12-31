"""SMS: normalisation des numeros et construction de la requete Twilio (aucun appel reseau reel)."""
import pytest

from app.services import notifications as n


@pytest.mark.parametrize("raw,expected", [
    ("+229 01 97 00 00 00", "+2290197000000"), ("0022901970000", "+22901970000"),
    ("01970000", "+22901970000"), ("(+33) 6 12 34 56 78", "+33612345678"), ("abc", None), ("", None),
])
def test_normalize_phone(raw, expected):
    assert n.normalize_phone(raw) == expected


def test_sms_desactive_sans_identifiants(monkeypatch):
    monkeypatch.setattr(n.settings, "twilio_account_sid", "")
    assert n.send_sms("+22901970000", "x") is False


def test_sms_requete_twilio(monkeypatch):
    monkeypatch.setattr(n.settings, "twilio_account_sid", "ACtest")
    monkeypatch.setattr(n.settings, "twilio_auth_token", "tok")
    monkeypatch.setattr(n.settings, "twilio_from_number", "+15550001111")
    seen = {}

    class R:
        def raise_for_status(self): pass

    monkeypatch.setattr(n.httpx, "post", lambda url, **kw: seen.update(url=url, **kw) or R())
    assert n.send_sms("01 97 00 00 00", "Bonjour") is True
    assert seen["url"].endswith("/Accounts/ACtest/Messages.json")
    assert seen["data"] == {"To": "+2290197000000", "From": "+15550001111", "Body": "Bonjour"}
    assert seen["auth"] == ("ACtest", "tok") and seen["timeout"] == 10.0
    assert n.send_sms("n'importe quoi", "x") is False
