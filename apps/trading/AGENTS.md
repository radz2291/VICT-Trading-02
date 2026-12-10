# Trading consumer

This directory is the fresh VICT Trading consumer selected on 10 December 2026. The first journey opens on a chart of generated market data. A trader can change instrument or timeframe, inspect and draw on the chart, then open replay or script tools while keeping chart context. At phone width the chart stays usable when those controls open or close.

Use the [G3-R handoff](../../docs/HANDOFF.md) and the [UI acceptance contract](../../docs/TRADING-UI-COHERENCE-2026-10-31.md). Compose the reusable trading packages with VICT stock controls and the selected catalog. Keep product configuration, navigation and injected data/storage adapters here. The trading packages own chart coordination, data completeness, replay and script behavior. Bind supported consequential actions through public VICT contracts.

Use a distinct consumer storage namespace. Exercise the legacy host only as a reference and test compatibility with generated records. The baseline supports 15m, 1h and 4h. Preserve explicit unavailable states when data or an interval is unsupported.
