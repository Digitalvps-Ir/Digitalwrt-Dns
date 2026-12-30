# Native nftables on the X28 DU

The tested DU runs the vendor 4.19.205 kernel with `CONFIG_MODVERSIONS=y`,
`CONFIG_NETFILTER_NETLINK=m` and `CONFIG_NF_TABLES` unset. Its local OpenWrt
23.05.5 SDK builds modules for 5.15.167. Matching the architecture or changing
the printed release of a module does not make these ABIs compatible.

In upstream 4.19.205, `struct net` contains its nftables state only when
`CONFIG_NF_TABLES` is enabled. The native implementation reads that member
directly. Enabling the option only during a build of a standalone module would
make it expect a kernel structure the running image was compiled without.
See [net_namespace.h](https://github.com/gregkh/linux/blob/v4.19.205/include/net/net_namespace.h)
and [nf_tables_api.c](https://github.com/gregkh/linux/blob/v4.19.205/net/netfilter/nf_tables_api.c).

## Board build inputs

Use the exact source and board build for the DU's vendor kernel, including
the deployed device tree, drivers and image packaging inputs. In a separate
build output directory, merge [the minimal set fragment](../engine/openwrt/x28-nftables-4.19.fragment)
into the extracted vendor configuration. [The build script](../scripts/build-x28-native-nftables.sh) automates this against the supplied vendor tree, config and toolchain. Build the kernel and modules together to regenerate
the kernel image, `Module.symvers` and the dependent modules. The fragment
targets tables and timed sets. A complete fw4 migration needs further kernel
features and its own firewall and policy-coverage tests.

The minimum acceptance test on a matching rebuilt image is to create an
`inet` table with timed IPv4 and IPv6 sets, add and expire elements with
`nft`, then confirm DigitalWRT DNS can populate and expire both sets over
reboot. Verify the modem, Ethernet, Wi-Fi, fw3 filtering and rollback on a spare
device or recoverable inactive boot slot. Firmware signing and packing are
board-specific. The current public [X28 kernel research issue](https://github.com/mralinp/zlt-x28-openwrt/issues/130)
describes the sibling FG360 SDK and the remaining vendor-source differences.

The exact DU source and matched module build metadata were unavailable for
this release. The native fragment has not been built into or booted as an
X28 image. The DNS package does not install a kernel module or change the
router's active firewall.

## Operational fw3 compatibility

On the original vendor kernel, a DNS rule can explicitly write into an
existing timeout-capable ipset. The firewall rule that consumes the set must
also use ipset. No nftables table is created on fw3.

```text
nftset @office=4,inet,fw4,dns4
nftset-ipset-map 4,inet,fw4,dns4=dwrt_dns4
```

With a compatible nftables kernel, omit the mapping to write to the native
set. The audit API exposes the count of mapped rules as `mapped_to_ipset`.
