{
  description = "Food";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
      mkPackages =
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};

          backend = pkgs.rustPlatform.buildRustPackage {
            pname = "food-backend";
            version = "0.1.0";
            src = ./backend;
            cargoLock.lockFile = ./backend/Cargo.lock;
            buildFeatures = [ "import-tools" ];
            cargoBuildFlags = [
              "--bin"
              "food-backend"
              "--bin"
              "import-foods"
            ];
            checkFlags = [ "--skip=data::" ];
          };

          frontend = pkgs.stdenvNoCC.mkDerivation (finalAttrs: {
            pname = "food-frontend";
            version = "0.1.0";
            src = ./frontend;

            pnpmDeps = pkgs.fetchPnpmDeps {
              inherit (finalAttrs) pname version src;
              pnpm = pkgs.pnpm_10;
              fetcherVersion = 4;
              hash = "sha256-0youuPl+olCs5iKcvNKLJIk2fwoRuyaYmsjM5DL3X4s=";
            };

            nativeBuildInputs = [
              pkgs.nodejs_24
              pkgs.pnpm_10
              pkgs.pnpmConfigHook
            ];

            buildPhase = ''
              runHook preBuild
              pnpm run build
              runHook postBuild
            '';

            installPhase = ''
              runHook preInstall
              mkdir -p "$out"
              cp -r dist/. "$out/"
              runHook postInstall
            '';
          });
        in
        {
          inherit backend frontend;
          default = backend;
        };
    in
    {
      packages = nixpkgs.lib.genAttrs systems mkPackages;
      nixosModules.default =
        {
          config,
          lib,
          pkgs,
          utils,
          ...
        }:

        let
          cfg = config.services.food;
          packages = self.packages.${pkgs.stdenv.hostPlatform.system};
          backendUrl = "http://127.0.0.1:${toString cfg.port}";
          proxy = {
            proxyPass = backendUrl;
            recommendedProxySettings = true;
          };

          sandbox = {
            EnvironmentFile = lib.mkIf (cfg.environmentFile != null) cfg.environmentFile;
            DynamicUser = true;
            User = cfg.user;

            CapabilityBoundingSet = [ "" ];
            LockPersonality = true;
            MemoryDenyWriteExecute = true;
            NoNewPrivileges = true;
            PrivateDevices = true;
            PrivateTmp = true;
            PrivateUsers = true;
            ProcSubset = "pid";
            ProtectClock = true;
            ProtectControlGroups = true;
            ProtectHome = true;
            ProtectHostname = true;
            ProtectKernelLogs = true;
            ProtectKernelModules = true;
            ProtectKernelTunables = true;
            ProtectProc = "invisible";
            ProtectSystem = "strict";
            RemoveIPC = true;
            RestrictAddressFamilies = [
              "AF_INET"
              "AF_INET6"
              "AF_UNIX"
            ];
            RestrictNamespaces = true;
            RestrictRealtime = true;
            RestrictSUIDSGID = true;
            SystemCallArchitectures = "native";
            SystemCallFilter = [
              "@system-service"
              "~@privileged"
              "~@resources"
            ];
            UMask = "0077";
          };

          offImport =
            {
              description,
              command,
              url,
              after ? [ ],
            }:
            {
              inherit description;
              wants = [ "network-online.target" ];
              after = [
                "network-online.target"
              ]
              ++ lib.optional config.services.postgresql.enable "postgresql.service"
              ++ after;
              environment = cfg.environment;
              serviceConfig = sandbox // {
                Type = "oneshot";
                ExecStart = utils.escapeSystemdExecArgs (
                  [
                    "${packages.backend}/bin/import-foods"
                    command
                  ]
                  ++ lib.concatMap (country: [
                    "--country"
                    country
                  ]) cfg.catalog.off.countries
                  ++ [ url ]
                );
              };
            };
        in
        {
          options.services.food = {
            enable = lib.mkEnableOption "Food";

            environment = lib.mkOption {
              type = lib.types.attrsOf lib.types.str;
              default = { };
              description = "Environment variables passed to Food.";
            };

            environmentFile = lib.mkOption {
              type = lib.types.nullOr lib.types.path;
              default = null;
              description = "Systemd environment file containing Food's config and secrets.";
              example = "/run/secrets/food-env";
            };

            user = lib.mkOption {
              type = lib.types.str;
              default = "food";
              description = "User that runs the Food services.";
            };

            port = lib.mkOption {
              type = lib.types.port;
              default = 8000;
              description = "Local port used by the Food backend.";
            };

            nginx = {
              enable = lib.mkEnableOption "the Food nginx virtual host";

              virtualHost = lib.mkOption {
                type = lib.types.str;
                description = "Name of the nginx virtual host used by Food.";
                example = "food.example.com";
              };
            };

            catalog = {
              off = {
                enable = lib.mkEnableOption "Open Food Facts imports";

                deltaSync = {
                  url = lib.mkOption {
                    type = lib.types.str;
                    description = "URL of the Open Food Facts delta index.";
                    example = "https://static.openfoodfacts.org/data/delta/index.txt";
                  };

                  timerConfig = lib.mkOption {
                    type = lib.types.attrsOf utils.systemdUtils.unitOptions.unitOption;
                    default = {
                      OnCalendar = "daily";
                      Persistent = true;
                      RandomizedDelaySec = "1h";
                    };
                    description = "systemd timer settings for the delta import.";
                  };
                };

                fullSync = {
                  url = lib.mkOption {
                    type = lib.types.str;
                    description = "URL of the full Open Food Facts JSONL export.";
                    example = "https://static.openfoodfacts.org/data/openfoodfacts-products.jsonl.gz";
                  };

                  timerConfig = lib.mkOption {
                    type = lib.types.attrsOf utils.systemdUtils.unitOptions.unitOption;
                    default = {
                      OnCalendar = "*-01-01 12:00:00";
                      Persistent = true;
                      RandomizedDelaySec = "1h";
                    };
                    description = "systemd timer settings for the full import.";
                  };
                };

                countries = lib.mkOption {
                  type = lib.types.nonEmptyListOf lib.types.str;
                  description = "Open Food Facts country tags to import.";
                  example = [
                    "en:finland"
                    "en:germany"
                  ];
                };
              };
            };
          };

          config = lib.mkIf cfg.enable (
            lib.mkMerge [
              {
                systemd.services.food = {
                  description = "Food backend";
                  wantedBy = [ "multi-user.target" ];
                  wants = [ "network-online.target" ];
                  after = [ "network-online.target" ];

                  environment = cfg.environment // {
                    HOST = "127.0.0.1";
                    PORT = toString cfg.port;
                  };

                  serviceConfig = sandbox // {
                    Type = "exec";
                    ExecStart = "${packages.backend}/bin/food-backend";
                    Restart = "always";
                    RestartSec = 5;
                    TimeoutStopSec = 45;
                  };
                };
              }

              (lib.mkIf cfg.catalog.off.enable {
                systemd.services.food-off-sync = offImport {
                  description = "Food Open Food Facts delta import";
                  command = "off-sync";
                  url = cfg.catalog.off.deltaSync.url;
                  after = [ "food-off-full-sync.service" ];
                };
                systemd.services.food-off-full-sync = offImport {
                  description = "Food Open Food Facts full import";
                  command = "off-full-sync";
                  url = cfg.catalog.off.fullSync.url;
                };

                systemd.timers.food-off-sync = {
                  wantedBy = [ "timers.target" ];
                  timerConfig = cfg.catalog.off.deltaSync.timerConfig;
                };
                systemd.timers.food-off-full-sync = {
                  wantedBy = [ "timers.target" ];
                  timerConfig = cfg.catalog.off.fullSync.timerConfig;
                };
              })

              (lib.mkIf cfg.nginx.enable {
                services.nginx = {
                  enable = true;

                  virtualHosts.${cfg.nginx.virtualHost} = {
                    root = packages.frontend;

                    locations = {
                      "/api/" = proxy;
                      "/auth/" = proxy;
                      "= /logout" = proxy;
                      "= /sign-in".tryFiles = "/sign-in/index.html =404";

                      "/assets/".extraConfig = ''
                        expires 1y;
                        add_header Cache-Control "public, immutable";
                      '';

                      "/".tryFiles = "$uri $uri/ /index.html";
                    };
                  };
                };
              })
            ]
          );
        };

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.playwright-driver.browsers
            pkgs.postgresql_18
            pkgs.nodejs_24
            pkgs.pnpm_10
            pkgs.rustc
            pkgs.cargo
            pkgs.cargo-watch
            pkgs.rustfmt
            pkgs.clippy
            pkgs.otel-tui
            pkgs.rust-analyzer
            pkgs.topcoat-cli
            pkgs.curl
            pkgs.git
            pkgs.bashInteractive
          ];
          RUST_SRC_PATH = "${pkgs.rustPlatform.rustLibSrc}";

          shellHook = ''
            export PLAYWRIGHT_BROWSERS_PATH="${pkgs.playwright-driver.browsers}"
            for chromium in "${pkgs.playwright-driver.browsers}"/chromium-*/chrome-linux64/chrome; do
              if [ -x "$chromium" ]; then
                export PLAYWRIGHT_CHROMIUM_EXECUTABLE="$chromium"
                break
              fi
            done
          '';
        };
      });
    };
}
