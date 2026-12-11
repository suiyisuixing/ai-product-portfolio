import json
from fractions import Fraction

import pytest

from calibrate import agreement_metrics, load_samples, messages


def test_hand_calculated_confusion_matrix():
    # TP=5, FN=1, FP=2, TN=2. p_o=7/10, p_e=(6*7+4*3)/100=27/50.
    pairs = ([("PASS", "PASS")] * 5 + [("PASS", "FAIL")]
             + [("FAIL", "PASS")] * 2 + [("FAIL", "FAIL")] * 2)
    metrics = agreement_metrics(pairs)
    assert (metrics["tp"], metrics["tn"], metrics["fp"], metrics["fn"]) == (5, 2, 2, 1)
    assert metrics["exact_agreement"] == "7/10"
    assert metrics["p_o"] == Fraction(7, 10)
    assert metrics["p_e"] == Fraction(27, 50)
    assert metrics["kappa"] == Fraction(8, 23)
    assert metrics["false_pass_rate"] == Fraction(1, 2)
    assert metrics["false_fail_rate"] == Fraction(1, 6)


def test_perfect_and_inverse_agreement():
    assert agreement_metrics([("PASS", "PASS"), ("FAIL", "FAIL")])["kappa"] == 1
    assert agreement_metrics([("PASS", "FAIL"), ("FAIL", "PASS")])["kappa"] == -1


def test_no_invented_result_at_zero_denominator():
    empty = agreement_metrics([])
    assert empty["n"] == 0
    assert empty["exact_agreement"] is empty["p_o"] is empty["p_e"] is empty["kappa"] is None
    single_class = agreement_metrics([("PASS", "PASS")])
    assert single_class["exact_agreement"] == "1/1"
    assert single_class["kappa"] is single_class["false_pass_rate"] is None


def test_frozen_responses_have_only_proven_blind_labels():
    samples, assets = load_samples()
    assert len(samples) == 24 and len(assets) == 6
    assert all(s["machine"] in {"pass", "fail", "review"} for s in samples)
    assert sum(s["human"] == "PASS" for s in samples) == 8
    assert sum(s["human"] == "FAIL" for s in samples) == 4
    assert all(s["human"] is None for s in samples if s["sample_id"].startswith("V2-"))


def test_anchor_carries_distinct_windows_without_response_labels():
    samples, assets = load_samples()
    q32 = next(s for s in samples if s["sample_id"] == "V1-Q32")
    a = json.loads(messages("A", q32, assets)[1]["content"])
    b = json.loads(messages("B", q32, assets)[1]["content"])
    assert set(a) == {"question", "answer"}
    assert {k: v for k, v in b.items() if k != "anchors"} == a
    assert set(b["anchors"]) == {
        "etf_slot_order", "case_rubric", "plan_context", "records", "source_cutoff_date", "allowed_source_ids"
    }
    assert [a["code"] for a in b["anchors"]["etf_slot_order"]] == [
        "512660", "512480", "515030", "515880", "515070", "515000"
    ]
    x, y = [r["selected"] for r in b["anchors"]["records"]]
    assert x["metrics"]["maxDrawdownPct"] > y["metrics"]["maxDrawdownPct"]
    assert x["holdout"]["maxDrawdownPct"] < y["holdout"]["maxDrawdownPct"]


def test_additional_blind_label_must_fingerprint_exact_answer(tmp_path):
    path = tmp_path / "labels.json"
    path.write_text(json.dumps({"labels": [
        {"sample_id": "V2-Q32", "blind_id": "review-ref", "verdict": "PASS", "answer_sha256": "bad"}
    ]}))
    with pytest.raises(ValueError, match="fingerprint mismatch"):
        load_samples(path)
