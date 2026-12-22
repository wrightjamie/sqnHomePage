# Changelog

All notable changes to this project are documented in this file.

## [1.7.0] - 2026-12-22 (Minor)

Add per-element JSON and ZIP image-bundle import/export with built-in example_data picker and pure-PHP ZIP fallback; harden security with CSRF protection, rate limiting, XSS sanitization, and SQLite pragmas; migrate all modals to centered native dialogs with polished Edit Image styling; modularize displayboard, admin, and CSS architecture; preserve duties on programme row copy/swap/clear with hover duty clear button and fix programme date rendering and drag-end errors

## [1.6.0] - 2026-12-13 (Minor)

Add DB v12 Squadron admin tab with Area Map, Org Chart, and Flights slide types, OpenStreetMap tiles, compact Org Chart editor controls, and dummy flights seeder; scale Awards Summary bars and headings fluidly using container queries on large kiosk screens

## [1.5.0] - 2026-12-09 (Minor)

Redesign mobile Training Programme and Cadet Awards layouts with collapsible card padding, compact duties/notes, and 2-column grids; move QAIC and Junior Leaders to MOI, simplify Radio labels, exclude Aviation Civilian Wings/PNTS, add tier-tinted backgrounds, remove red rank text, zero-count fading, and Page X of Y pills; sync slide image pan/zoom animation timing to the slideshow interval; add dummy programme seeder CLI utility

## [1.4.1] - 2026-12-09 (Fix)

Fix image slide transition snap-back with leaving grace period, add configurable 80-100% image fit with GPU translate3d horizontal/vertical pan, fix edit-marker positioning bug, and deduplicate slideshow CSS with full RAF token coverage

## [1.4.0] - 2026-12-09 (Minor)

Add Cadet Awards displayboard slides (Individual, Roll of Honour, Recent Awards, dedicated Classifications showcase, and 2x2 PTS summary), PERSEC-safe Dashy List and Matrix CSV smart sync (DB v11), updated RAFAC badge assets, and portrait 2-column responsive layout

## [1.3.1] - 2026-12-06 (Fix)

Optimize kiosk performance with active-only GPU slide transforms, sliding-window image hydration, server-side editor asset stripping in localStorage kiosk mode, and early GET session lock release, plus enlarge QR codes with RAF blue palette styling

## [1.3.0] - 2026-12-06 (Minor)

Add automatic displayboard content, midnight day-rollover, and asset-version refresh (DB v10, check_updates API), add Refresh Page button to 5-tap kiosk dialog, roll programme slides forward on non-parade days with native settings dialog, and sort programme slide classifications in configured order

## [1.2.0] - 2026-12-05 (Minor)

Add device-local kiosk mode (set_kiosk permission, DB v8-v9), 5-tap logo exclusive accordion dialog with QR code phone approval (index.php?page=kiosk_approve), updated README, and expanded frontend/backend test coverage

## [1.1.0] - 2026-12-05 (Minor)

Add URL kiosk mode (?kiosk=1) for slideshow-only display boards while retaining slideshow playback controls, swipe navigation, programme date-shift controls, and RAF brand swoosh

## [1.0.0] - 2026-12-02 (Major)

Initial versioned release including security hardening (upload validation, RBAC enforcement, document access controls, XSS remediation, CLI reset codes), admin/profile/programme bug fixes, centralized DB schema (v7), and SemVer version management.
