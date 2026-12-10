// Turns on the history pilot (EAGLE_HISTORY_PILOT) for the modules a test file loads after this one. Each test file
// runs in its own process, so the flag never reaches the other files. Import it before any module of the app.
globalThis.__EAGLE_TEST_ENV__ = { EAGLE_HISTORY_PILOT: true };
