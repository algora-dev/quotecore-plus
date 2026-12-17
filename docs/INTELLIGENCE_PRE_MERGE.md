# Intelligence pre-merge checklist

- Restore finite workspace and per-job AI request allowances before merging Intelligence into `main`.
- Remove `QC_INTELLIGENCE_UNCAPPED_TESTING` from the isolated Intelligence Vercel project and verify the effective allowance on a fresh test job.
- Confirm a rejected reservation leaves the saved job recoverable, shows the reason, and does not increase recorded usage.
