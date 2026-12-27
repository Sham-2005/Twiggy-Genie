# Final Submission Checklist — Twiggy Genie X

| Deliverable                                                | Status                 | Location / Notes                                                                                                 |
| ---------------------------------------------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Source repository                                          | READY                  | [Sham-2005/Twiggy-Genie](https://github.com/Sham-2005/Twiggy-Genie) (branch `main`)                              |
| Live frontend deployment URL (Vercel)                      | LIVE                   | https://twiggy-genie-liart-eta.vercel.app                                                                        |
| Live backend + Remote MCP URL (Render)                     | LIVE                   | https://twiggy-genie-mb3w.onrender.com (MCP: `/mcp`, health: `/health/ready`)                                    |
| Evaluator token endpoint (`POST /api/eval/token`)          | IMPLEMENTED LOCALLY    | Verified via `tests/unit/eval-token.test.ts`; live on Render after next deploy of `main`                         |
| Reproducible 40-intent evaluation runner (`pnpm eval:run`) | VERIFIED               | [round2-eval-report.md](evaluations/round2-eval-report.md) (`40/40`, `100%`, `0` violations, `$0` deterministic) |
| Live MCP contract evaluator (`pnpm eval:mcp:live`)         | VERIFIED               | Non-destructive evaluation against `https://twiggy-genie-mb3w.onrender.com/mcp`                                  |
| Root system architecture doc                               | READY                  | [ARCHITECTURE.md](../ARCHITECTURE.md)                                                                            |
| Main README (live URLs, 13 tools, eval metrics)            | READY                  | [README.md](../README.md)                                                                                        |
| Round-2 compliance report                                  | READY                  | [FINAL_ROUND2_COMPLIANCE_REPORT.md](FINAL_ROUND2_COMPLIANCE_REPORT.md)                                           |
| Phase 11.2 live Render verification report                 | READY                  | [PHASE_11_2_RENDER_PRODUCTION_VERIFICATION.md](PHASE_11_2_RENDER_PRODUCTION_VERIFICATION.md)                     |
| Production dependencies (`pnpm audit --prod`)              | CLEAN (`0` advisories) | `zod@4.6.7`, `effect@3.22.6`; `7` dev/test-only advisories deferred                                              |
| Working-tree secret hygiene (Gitleaks + stray files)       | CLEAN                  | `0` working-tree leaks; stray 0-byte root files already removed in Phase 10.1                                    |
| Demo video                                                 | PENDING                | Script ready at [DEMO_SCRIPT.md](DEMO_SCRIPT.md)                                                                 |

## Remaining Owner Actions After Committing `main`

1. **Deploy updated `main` to Render** so `POST /api/eval/token` becomes live alongside `/mcp` (then optionally run `node scripts/mcp-live-eval.mjs --use-eval-token`).
2. **Verify `CORS_ORIGIN` on Render** equals `https://twiggy-genie-liart-eta.vercel.app` (no trailing slash) and confirm browser login/reload persistence.
3. **Resolve live Gemini fallback / `30s–42s` latency** observed in Phase 11.2 (inspect Render logs for `GEMINI_API_KEY` quota / `AI_MODEL=gemini-2.0-flash` status, or set `AI_PROVIDER=none`).
4. **Confirm credential hygiene** (Supabase DB password rotation & fresh distinct JWT secrets in Render; optional cleanup of `p112-grp-%@twiggy.local` stub rows).
5. **Record 5–7 min demo video** following [DEMO_SCRIPT.md](DEMO_SCRIPT.md).
