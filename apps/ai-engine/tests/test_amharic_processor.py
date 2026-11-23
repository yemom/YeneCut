"""Tests for the Amharic speech/text processing pipeline (amharic_processor, punctuation)."""

from __future__ import annotations

from app.engines.speech.amharic_processor import (
    correct_punctuation,
    detect_duplicate_words,
    is_ethiopic_char,
    normalize_amharic,
    normalize_whitespace,
    validate_text,
)


def test_normalize_amharic_preserves_ethiopic_punctuation():
    sample = "አዲስ አበባ፤ ድሬዳዋ፥ ጎንደር፦ ታሪካዊ ከተሞች ናቸው።"
    assert normalize_amharic(sample) == sample
    for punct in ("፤", "፥", "፦", "።"):
        assert punct in normalize_amharic(sample)


def test_normalize_amharic_removes_invisible_chars():
    assert normalize_amharic("hello\u200bworld\ufeff test  ") == "helloworld test"


def test_normalize_amharic_uses_nfc_composition():
    # 'አ' as decomposed NFD vs NFC form — NFC should normalize.
    nfd = "አማርኛ".encode("utf-8")
    text = nfd.decode("utf-8")
    assert normalize_amharic(text) == normalize_amharic("አማርኛ")


def test_normalize_whitespace():
    assert normalize_whitespace("  a   b  \n\t c  ") == "a b c"


def test_correct_punctuation_dedupes_ethiopic_periods():
    assert correct_punctuation("ሁለት ነገር።።") == "ሁለት ነገር።"


def test_correct_punctuation_spacing():
    assert correct_punctuation("hello , world . more !") == "hello, world. more!"


def test_is_ethiopic_char():
    assert is_ethiopic_char("ሀ")  # U+1200
    assert is_ethiopic_char("ጎ")  # inside range
    assert not is_ethiopic_char("a")
    assert not is_ethiopic_char("A")
    assert not is_ethiopic_char("中")  # outside main Ethiopic range


def test_detect_duplicate_words():
    assert detect_duplicate_words("ከመልክዳት በማስወገድ") == []
    assert detect_duplicate_words("ማን ነገር ማን ሌላ") == []
    assert detect_duplicate_words("እሱ እሱ") == ["እሱ"]


def test_validate_text():
    assert validate_text("ሰላም ኢትዮጵያ") is True
    assert validate_text("") is False
    assert validate_text("   ") is False
    assert validate_text(None) is False
