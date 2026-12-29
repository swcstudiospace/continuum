{ self }:
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.programs.continuum;
in
{
  options.programs.continuum = {
    enable = lib.mkEnableOption "CONTINUUM coding agent";

    package = lib.mkOption {
      type = lib.types.package;
      default = self.packages.${pkgs.stdenv.hostPlatform.system}.default;
      defaultText = lib.literalExpression "inputs.continuum.packages.${pkgs.stdenv.hostPlatform.system}.default";
      description = "CONTINUUM package to install system-wide.";
    };
  };

  config = lib.mkIf cfg.enable {
    environment.systemPackages = [ cfg.package ];
  };
}
