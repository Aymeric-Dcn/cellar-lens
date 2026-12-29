import pytest
from cellarlens.sommelier.window import (
    DEFAULT_AGEING,
    appellations,
    estimate,
    find_appellation,
    find_for_wine,
    status,
)


@pytest.mark.parametrize(
    ("text", "colour", "name"),
    [
        ("CHÂTEAUNEUF DU PAPE", "red", "Châteauneuf-du-Pape"),
        ("St-Emilion Grand Cru", "red", "Saint-Émilion Grand Cru"),
        ("Appellation Chablis Grand Cru Contrôlée", "white", "Chablis Grand Cru"),
        ("Chablis", "white", "Chablis"),
        ("Vin Jaune", "white", "Château-Chalon"),
    ],
)
def test_finds_the_most_specific_appellation(text, colour, name):
    assert find_appellation(text, colour).name == name


@pytest.mark.parametrize(
    ("appellation", "colour", "vintage", "expected"),
    [
        ("Sauternes", "sweet", 2015, "peak"),
        ("Champagne Premier Cru", "sparkling", 2019, "peak"),
        ("Appellation Bergerac Contrôlée", "red", 2002, "past"),
        ("Appellation Côtes de Bourg Contrôlée", "red", 1999, "past"),
    ],
)
def test_real_labels(appellation, colour, vintage, expected):
    known = find_appellation(appellation, colour)
    w = estimate(
        appellation=appellation,
        colour=colour,
        style=known.style,
        vintage=vintage,
        this_year=2026,
    )
    print(known.name, w)
    assert w.source == "appellation"
    assert status(2026, w.drink_from, w.peak_from, w.peak_to, w.drink_to) == expected


def test_colour_separates_appellations_that_share_a_name():
    assert find_appellation("Sancerre", "red").style == "red_light"
    assert find_appellation("Sancerre", "white").style == "white_crisp"


def test_does_not_match_inside_a_word():
    assert find_appellation("Portofino", "fortified") is None


def test_knowledge_base_is_consistent():
    for entry in appellations():
        assert list(entry.ageing) == sorted(entry.ageing), entry.name
        assert entry.style in DEFAULT_AGEING, entry.name


def test_estimate_prefers_appellation_then_ai_then_style():
    args = {"colour": "red", "style": "red_medium", "vintage": 2020, "this_year": 2026}
    assert estimate(appellation="Pauillac", ai_ageing=(1, 2), **args).source == "appellation"
    ai = estimate(appellation="Somewhere", ai_ageing=(2, 10), **args)
    assert (ai.drink_from, ai.peak_from, ai.peak_to, ai.drink_to) == (2022, 2024, 2028, 2030)
    assert estimate(appellation="Somewhere", **args).source == "style"


def test_non_vintage_is_ready_now():
    window = estimate(
        appellation="Champagne", colour="sparkling", style="sparkling", vintage=None, this_year=2026
    )
    assert window.drink_from == 2026
    assert window.drink_to == 2029


@pytest.mark.parametrize(
    ("year", "expected"),
    [
        (2021, "too_young"),
        (2022, "ready"),
        (2024, "peak"),
        (2028, "peak"),
        (2029, "drink_soon"),
        (2030, "drink_soon"),
        (2031, "past"),
    ],
)
def test_status_through_the_years(year, expected):
    assert status(year, 2022, 2024, 2028, 2030) == expected


def test_last_year_is_urgent_even_when_it_is_also_the_peak():
    assert status(2026, 2024, 2025, 2026, 2026) == "drink_soon"


@pytest.mark.parametrize(
    ("place", "colour", "grapes", "name"),
    [
        ("Alsace", "white", ["Gewurztraminer"], "Alsace Gewurztraminer"),
        ("Alsace", "white", ["Pinot Gris"], "Alsace Pinot Gris"),
        ("Alsace", "white", ["Riesling"], "Alsace Riesling"),
        ("Alsace", "white", ["Riesling", "Muscat"], "Alsace"),
        ("Alsace", "white", ["Sylvaner"], "Alsace"),
        ("Alsace Grand Cru", "white", ["Riesling"], "Alsace Grand Cru"),
        ("Alsace Vendanges Tardives", "sweet", ["Pinot Gris"], "Alsace Vendanges Tardives"),
        ("Arbois", "white", ["Savagnin"], "Arbois"),
    ],
)
def test_the_grape_makes_alsace_more_precise(place, colour, grapes, name):
    assert find_for_wine(place, colour, grapes).name == name
