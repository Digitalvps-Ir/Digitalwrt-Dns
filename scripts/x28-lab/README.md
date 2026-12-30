# X28 DU resolver fixtures

Use a private temporary directory on the X28. Build bench.c and tap-client.c for Linux ARM64, copy them as executable bench and tap-client, and copy the shell and Lua files. The fixtures run on reserved lab interfaces and ports and require root for the TAP and its temporary firewall rule.

Run bench-lab.sh with the engine executable path and optionally a sample count and rate. The default runs 2,500 queries at 100 per second in each of eight matched rounds. It uses only loopback and stops both the fixture upstream and the current trial resolver on exit. The SmartDNS binary is provided by the router's installed package.

Run mac-lab.sh with the engine executable, virtual client number (2 or 3), and a fixture name. Start a fresh instance for each case. For client 2, one.deny.fixture.test should return NXDOMAIN and group.fixture.test should return 198.51.100.42 from the test group. Both names should return 198.51.100.41 for client 3. Client traffic stays on a private TAP on the physical router; neither a real WLAN profile nor the production DNS settings are involved.
