import pytest
from cellarlens.sommelier.pairing import dishes_for, match_dish, pairing_score
from cellarlens.sommelier.window import find_appellation


def best_style(text):
    weights = match_dish(text).weights
    return max(weights, key=weights.get)


@pytest.mark.parametrize(
    ("text", "style"),
    [
        ("Côte de bœuf au barbecue", "red_full"),
        ("huîtres", "white_crisp"),
        ("une raclette", "white_crisp"),
        ("Roquefort", "sweet"),
        ("fondant au chocolat", "fortified"),
        ("green curry", "white_aromatic"),
        ("lamb shoulder", "red_full"),
    ],
)
def test_understands_french_and_english(text, style):
    assert best_style(text) == style


def test_specific_dish_wins_over_generic_word():
    assert match_dish("goat cheese").labels_en == ("Goat cheese",)
    assert match_dish("pâtes fraîches").labels_en == ("Tomato pasta, lasagne",)
    assert match_dish("pâtes au saumon").labels_en == ("Carbonara or creamy pasta",)


def test_two_dishes_need_a_wine_that_suits_both():
    match = match_dish("chicken curry")
    assert set(match.labels_en) == {"Roast chicken", "Spicy Asian food"}
    assert match.weights["red_full"] < 0.4


def test_unknown_dish():
    assert match_dish("xyzzy") is None
    assert match_dish("") is None


def test_classic_pairing_gets_a_bonus():
    match = match_dish("huîtres")
    muscadet = find_appellation("Muscadet", "white")
    assert pairing_score(match, "white_crisp", muscadet.name) == (1.0, True)
    plain, classic = pairing_score(match, "sparkling", "Champagne")
    assert plain == 0.85 and not classic


def test_finds_what_to_cook_for_a_bottle():
    alsace = dishes_for("white_aromatic", "Alsace")
    assert ("Choucroute", True) in [(dish.en, classic) for dish, classic in alsace]
    sauternes = [dish.en for dish, _ in dishes_for("sweet", "Sauternes")]
    assert "Foie gras" in sauternes[:3]
    # Classics first, and never a poor match just to fill the list.
    order = [classic for _, classic in alsace]
    assert order == sorted(order, reverse=True)
    assert 0 < len(dishes_for("fortified", None)) <= 6
