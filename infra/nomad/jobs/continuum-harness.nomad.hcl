# continuum-harness: the Continuum Harness Cosmo Core service on the Cosmo
# Nomad estate (datacenter cosmo, agent cosmo-nomad on 127.0.0.1:5646).
# Design, prerequisites, waves and rollback: infra/nomad/README.md.
#
# The harness runs as a raw_exec task on the host because its boot
# connections reach host-bound surfaces: loopback listeners, /etc service env
# and TLS files read via `sudo -n`, and sibling checkouts under
# /home/administrator/src/repos. The cosmo-nomad agent drop-in
# (agent/zz-continuum-harness.hcl) adds raw_exec; the systemd drop-in
# (agent/cosmo-nomad-continuum-harness.conf) resets CapabilityBoundingSet so
# `sudo -n` works. The task runs as the agent user (administrator).
#
# Release: /data/opt/continuum-harness/current is a full checkout at a pinned
# commit. The prestart task runs `bun install` in that directory before the
# service task starts. The main task runs `bun packages/continuum/src/serve.ts`.
#
# Secrets: this file contains no credential. The Databend root password is the
# Nomad variable nomad/jobs/cosmo-databend/credentials field root_password;
# the NATS token is the host file
# /home/administrator/.omega-host/nats/token. Both render into the task's
# secrets directory (0600, exposed as NOMAD_SECRETS_DIR) and are read from
# disk by the process at call time. OMEGA_NATS_URL is rendered from the
# cosmo-nats Nomad service registration.
#
# Rollback: nomad job stop -address=http://127.0.0.1:5646 continuum-harness

job "continuum-harness" {
  datacenters = ["cosmo"]
  namespace   = "default"
  type        = "service"

  update {
    max_parallel      = 1
    canary            = 0
    auto_revert       = true
    health_check      = "checks"
    min_healthy_time  = "30s"
    healthy_deadline  = "10m"
    progress_deadline = "15m"
  }

  group "harness" {
    count = 1
    # Give Nomad time to deregister /ready before SIGTERM drains the flow.
    shutdown_delay = "10s"

    # raw_exec shares the host network namespace. The dynamic http port is
    # exported as NOMAD_PORT_http; with the agent's network_interface "lo"
    # NOMAD_IP_http is 127.0.0.1, keeping the service loopback-only.
    network {
      mode = "host"
      port "http" {}
    }

    # Nomad service discovery; the health check drives update.health_check.
    service {
      name         = "continuum-harness"
      provider     = "nomad"
      port         = "http"
      address_mode = "host"
      tags         = ["continuum", "harness", "cosmo-core"]

      check {
        type     = "http"
        path     = "/ready"
        port     = "http"
        interval = "10s"
        timeout  = "5s"
      }
    }

    # Prestart: install the pinned checkout's dependencies in the release
    # directory. --ignore-scripts keeps lifecycle scripts out of the install.
    task "install" {
      driver = "raw_exec"

      lifecycle {
        hook = "prestart"
      }

      config {
        command  = "bun"
        args     = ["install", "--frozen-lockfile", "--ignore-scripts"]
        work_dir = "/data/opt/continuum-harness/current"
      }

      resources {
        cpu    = 1000
        memory = 1024
      }

      restart {
        attempts = 2
        interval = "10m"
        delay    = "5s"
        mode     = "fail"
      }
    }

    task "harness" {
      driver = "raw_exec"

      config {
        command  = "bun"
        args     = ["packages/continuum/src/serve.ts"]
        work_dir = "/data/opt/continuum-harness/current"
      }

      env {
        HOME                         = "/home/administrator"
        HARNESS_CORE_REPO            = "/home/administrator/src/repos/gsd-pstack"
        HARNESS_SWARM_REPO           = "/home/administrator/src/repos/agent-swarm"
        OMEGA_DATABEND_URL           = "http://127.0.0.1:8000"
        OMEGA_DATABEND_USER          = "root"
        OMEGA_DATABEND_ROLE          = ""
        OMEGA_DATABEND_PASSWORD_PATH = "${NOMAD_SECRETS_DIR}/databend.pass"
        OMEGA_NATS_TOKEN_PATH        = "${NOMAD_SECRETS_DIR}/nats.token"
        HARNESS_COSMO_URL            = "https://baremetal-jxyc.hedgehog-mooneye.ts.net:8444/connector/tools/run"
        HARNESS_SERVICE_HOST         = "${NOMAD_IP_http}"
        HARNESS_SERVICE_PORT         = "${NOMAD_PORT_http}"
      }

      # Secret: Databend root password from the estate Nomad variable.
      # Rendered into <task>/secrets/databend.pass (NOMAD_SECRETS_DIR).
      template {
        data        = <<-EOF
{{ with nomadVar "nomad/jobs/cosmo-databend/credentials" }}{{ .root_password }}{{ end }}
EOF
        destination = "secrets/databend.pass"
        perms       = "0600"
        change_mode = "restart"
        splay       = "5s"
      }

      # Secret: NATS token from the 0600 host file (the base cosmo-nomad.hcl
      # sets client.template.disable_file_sandbox = true for this read).
      # Rendered into <task>/secrets/nats.token (NOMAD_SECRETS_DIR).
      template {
        data        = <<-EOF
{{ file "/home/administrator/.omega-host/nats/token" | trimSpace }}
EOF
        destination = "secrets/nats.token"
        perms       = "0600"
        change_mode = "restart"
        splay       = "5s"
      }

      # Service discovery: OMEGA_NATS_URL comes from the cosmo-nats Nomad
      # service registration. The env template is read back as environment
      # variables and restarts the task when the address changes.
      template {
        data        = <<-EOF
OMEGA_NATS_URL=nats://{{ range nomadService "cosmo-nats" }}{{ .Address }}:{{ .Port }}{{ end }}
EOF
        destination = "local/nats.env"
        env         = true
        perms       = "0600"
        change_mode = "restart"
      }

      kill_signal  = "SIGTERM"
      kill_timeout = "30s"

      resources {
        cpu    = 2000
        memory = 2048
      }

      restart {
        attempts = 5
        interval = "10m"
        delay    = "10s"
        mode     = "delay"
      }

      logs {
        max_files     = 5
        max_file_size = 50
      }
    }
  }
}
