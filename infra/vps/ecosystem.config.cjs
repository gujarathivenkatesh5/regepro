// Optional PM2 configuration (alternative to systemd units in infra/vps/systemd/).
module.exports = {
  apps: [
    {
      name: "reviewgeniepro-web",
      cwd: "/opt/reviewgeniepro/current",
      script: ".output/server/index.mjs",
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "2G",
      env: {
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: "3000",
        NODE_OPTIONS: "--max-old-space-size=2048",
      },
      out_file: "/var/log/reviewgeniepro/web-out.log",
      error_file: "/var/log/reviewgeniepro/web-err.log",
      merge_logs: true,
      time: true,
      kill_timeout: 30000,
    },
    {
      name: "reviewgeniepro-worker",
      cwd: "/opt/reviewgeniepro/current",
      script: "dist-worker/worker/index.js",
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "1G",
      env: {
        NODE_ENV: "production",
        NODE_OPTIONS: "--max-old-space-size=1024",
      },
      out_file: "/var/log/reviewgeniepro/worker-out.log",
      error_file: "/var/log/reviewgeniepro/worker-err.log",
      merge_logs: true,
      time: true,
      kill_timeout: 60000,
    },
  ],
};
