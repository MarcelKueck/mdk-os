-- Runs once when the local volume is created: separate databases for Vitest
-- and the Playwright smoke test. Both are reset by their test runs.
CREATE DATABASE mdk_os_test OWNER mdk;
CREATE DATABASE mdk_os_e2e OWNER mdk;
