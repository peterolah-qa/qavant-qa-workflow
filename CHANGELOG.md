# Changelog

## v1.0.0 – 2026-12-08 (W0)

- Config schema (`schema/qa-workflow.config.schema.json`) and validator: schema first, then every path the config names must exist
- Reusable workflow `config-check.yml` for projects (`uses: …@v1`)
- Self-check with a control: broken configs in `examples/invalid` must be rejected
- Example config from Qavant Pay
