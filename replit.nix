{ pkgs }: {
  deps = with pkgs; [ python313 uv git ffmpeg nodejs_22 ];
}
