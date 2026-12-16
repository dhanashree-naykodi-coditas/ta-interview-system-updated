# SET — Settings & Configuration: Tests

| | |
|---|---|
| Phase | 6 |
| Status | v0.1, approved at G3 on 2026-12-16 |
| Version | v0.1 |
| Gate | G3 |
| Related | [spec.md](spec.md) · [tasks.md](tasks.md) · [../../requirements/acceptance-criteria.md](../../requirements/acceptance-criteria.md) |

| ID | Scenario | Covers: | Level | Steps | Expected result |
|---|---|---|---|---|---|
| TC-SET-01 | Time zone is configurable and applied | AC-FR-SET-01-1 | integration | Set `office_time_zone` to another zone; request the day view boundaries | Day range follows the zone; default is `Asia/Kolkata` |
| TC-SET-02 | Constants are fixed and not editable | AC-FR-SET-02-1 | unit + API | Attempt `setting set` on `max_extensions`; read public settings | Unknown key rejected; public endpoint returns 15 and 2 |
| TC-SET-03 | Environment validation fails fast | AC-FR-SET-03-1 | unit | Start with a missing and an invalid variable | Exit code 1; output lists variable names only, no values |
| TC-SET-04 | Setting bounds | AC-FR-SET-01-1 | unit | Set `lockout_minutes` to 0 and to 9999; set a bad zone name | All rejected with a clear message; stored value unchanged |
| TC-SET-05 | Changes are audited and reach all readers | AC-FR-SET-03-1 | integration | Run `setting set`; read from two app instances after the cache interval | `setting.changed` audit row with old and new value; both instances return the new value within 60 s |
| TC-SET-06 | Public settings require a session | AC-FR-SET-02-1 | API | Call without and with a session | 401, then the documented subset only |
| TC-SET-07 | Push templates accept only whitelisted placeholders | AC-FR-SET-03-1 | unit | Set a body containing `{email}` | Rejected; BR-N-06 cannot be bypassed |

## Coverage check
All three active FR covered. FR-SET-04 withdrawn.
