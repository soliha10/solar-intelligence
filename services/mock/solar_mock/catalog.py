"""Demo portfolio: three fictional plants, their blocks/inverters and O&M crews.

Names follow the "СЭС-N · <region>" pattern; none of them is a real plant or company. A block is
one inspection row of the digital twin and is fed by one inverter station (block A -> INV-A).
"""

from dataclasses import dataclass, field
from datetime import date

PERIOD_START = date(2025, 12, 1)  # 12 full months of history
PERIOD_END = date(2026, 11, 30)
DEMO_DAY = date(2026, 11, 26)  # intraday 15-min SCADA is generated for the 7 days ending here
INTRADAY_DAYS = 7
TZ_OFFSET_H = 5  # Asia/Tashkent
TARIFF_SUM_PER_KWH = 900  # conditional demo tariff, used only to express losses in so'm
SEED = 42


@dataclass(frozen=True)
class Plant:
    key: str
    name: str
    region: str
    latitude: float
    longitude: float
    capacity_mw: float
    blocks: int
    panels_per_row: int
    sim_seed: int
    commissioned: date
    cleaning_every_days: int
    crew: str
    soiling_rate: float  # base soiling loss per day, fraction
    defect_rate: float  # share of twin panels with a simulated defect (twin ground truth)
    inverter_eff: tuple[float, ...] = field(default=())

    @property
    def block_labels(self) -> list[str]:
        return [chr(ord("A") + i) for i in range(self.blocks)]

    @property
    def inverters(self) -> list[str]:
        return [f"INV-{b}" for b in self.block_labels]

    @property
    def block_kw(self) -> float:
        return self.capacity_mw * 1000 / self.blocks


PLANTS = [
    Plant(
        key="ses-1", name="СЭС-1 · Навоийская область", region="Навоийская область",
        latitude=40.1015, longitude=65.3715, capacity_mw=100, blocks=6, panels_per_row=12, sim_seed=42,
        commissioned=date(2023, 9, 1), cleaning_every_days=35, crew="OM-1", soiling_rate=0.0021, defect_rate=0.18,
        inverter_eff=(0.985, 0.982, 0.986, 0.979, 0.984, 0.981),
    ),
    Plant(
        key="ses-2", name="СЭС-2 · Бухарская область", region="Бухарская область",
        latitude=39.7745, longitude=64.4286, capacity_mw=45.5, blocks=4, panels_per_row=10, sim_seed=7,
        commissioned=date(2024, 4, 15), cleaning_every_days=30, crew="OM-2", soiling_rate=0.0026, defect_rate=0.2,
        inverter_eff=(0.984, 0.987, 0.980, 0.983),
    ),
    Plant(
        key="ses-3", name="СЭС-3 · Самаркандская область", region="Самаркандская область",
        latitude=39.9480, longitude=66.5520, capacity_mw=60, blocks=5, panels_per_row=10, sim_seed=19,
        commissioned=date(2024, 11, 20), cleaning_every_days=40, crew="OM-3", soiling_rate=0.0017, defect_rate=0.18,
        inverter_eff=(0.986, 0.983, 0.985, 0.982, 0.987),
    ),
]

CREWS = [
    {"code": "OM-1", "name": "Бригада O&M №1", "base": "Навои", "members": 4, "plants": ["ses-1"], "vehicle": "Пикап O&M-01"},
    {"code": "OM-2", "name": "Бригада O&M №2", "base": "Бухара", "members": 3, "plants": ["ses-2"], "vehicle": "Пикап O&M-02"},
    {"code": "OM-3", "name": "Бригада O&M №3", "base": "Самарканд", "members": 3, "plants": ["ses-3"], "vehicle": "Пикап O&M-03"},
    {"code": "CLN-1", "name": "Бригада очистки", "base": "Навои", "members": 5, "plants": ["ses-1", "ses-2", "ses-3"], "vehicle": "Робот очистки"},
]

# Event-driven demo (concept module 5): INV-C of СЭС-1 loses output from 13:30 on the demo day
# because of the simulated hotspot on PANEL-C06 (the drone confirms it in the 60 s demo scenario).
DEMO_FAULT = {"plant": "ses-1", "inverter": "INV-C", "from": "13:30", "factor": 0.82, "panel": "PANEL-C06"}
