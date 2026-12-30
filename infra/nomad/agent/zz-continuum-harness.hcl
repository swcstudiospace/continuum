# Continuum Harness drop-in for the cosmo-nomad agent.
# Install to /etc/cosmo-nomad.d/zz-continuum-harness.hcl; the filename sorts
# after cosmo-nomad.hcl so these blocks merge into the base agent config.
#
# Docker stays enabled for the cosmo-databend and cosmo-nats data-plane jobs;
# raw_exec is added for job continuum-harness, whose boot connections use
# host loopback, /etc files via sudo -n, and sibling checkouts that a
# container cannot reach (see infra/nomad/README.md).
#
# Rollback: remove this file, then restart cosmo-nomad; the base config's
# docker-only allowlist applies again.

client {
  options {
    "driver.allowlist" = "docker,raw_exec"
  }
}

plugin "raw_exec" {
  config {
    enabled = true
  }
}
