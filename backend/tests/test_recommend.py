from types import SimpleNamespace

from cellarlens.sommelier.pairing import match_dish
from cellarlens.sommelier.recommend import recommend

YEAR = 2026


def wine(
    id, *, colour="red", style="red_full", price=20.0, window=(2020, 2023, 2030, 2034), app=""
):
    return SimpleNamespace(
        id=id,
        appellation=app,
        colour=colour,
        style=style,
        worth=price,
        drink_from=window[0],
        peak_from=window[1],
        peak_to=window[2],
        drink_to=window[3],
    )


ENDING = (2015, 2018, 2024, 2027)


def ids(suggestions):
    return [s.wine_id for s in suggestions]


def test_dish_filters_out_bad_matches():
    wines = [wine(1), wine(2, colour="white", style="white_crisp")]
    assert ids(recommend(wines, year=YEAR, dish=match_dish("huîtres")).suggestions) == [2]


def test_at_equal_pairing_the_bottle_that_cannot_wait_comes_first():
    wines = [wine(1), wine(2, window=ENDING)]
    result = recommend(wines, year=YEAR, dish=match_dish("steak"))
    assert ids(result.suggestions) == [2, 1]
    assert "drink_soon" in result.suggestions[0].reasons


def test_great_bottles_are_held_back_on_ordinary_evenings():
    wines = [wine(1, price=120), wine(2, price=12)]
    everyday = recommend(wines, year=YEAR, dish=match_dish("steak"))
    assert ids(everyday.suggestions) == [2]
    assert ids(everyday.held_back) == [1]
    special = recommend(wines, year=YEAR, dish=match_dish("steak"), occasion="special")
    assert ids(special.suggestions) == [1, 2]


def test_budget_and_young_wines_are_counted_not_silently_dropped():
    wines = [
        wine(1, price=30),
        wine(2, price=10, window=(2030, 2032, 2040, 2045)),
        wine(3, price=10),
    ]
    result = recommend(wines, year=YEAR, max_price=15)
    assert ids(result.suggestions) == [3]
    assert (result.over_budget, result.too_young) == (1, 1)


def test_unknown_price_is_kept_and_flagged():
    result = recommend([wine(1, price=None)], year=YEAR, max_price=15)
    assert "no_price" in result.suggestions[0].reasons


def test_without_a_dish_urgency_leads():
    wines = [wine(1, price=8), wine(2, price=30, window=ENDING)]
    assert ids(recommend(wines, year=YEAR).suggestions) == [2, 1]


def test_a_faded_wine_ranks_below_one_at_its_last_call():
    wines = [wine(1, window=(2010, 2012, 2018, 2022)), wine(2, window=ENDING)]
    assert ids(recommend(wines, year=YEAR).suggestions) == [2, 1]
