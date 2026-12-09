#!/usr/bin/env python3
"""Verify the app + WidgetKit extension before packaging an unsigned IPA."""
import argparse
import plistlib
from pathlib import Path


def verify(app: Path) -> None:
    def load(bundle: Path) -> dict:
        with (bundle / "Info.plist").open("rb") as source:
            return plistlib.load(source)

    def require(condition: bool, message: str) -> None:
        if not condition:
            raise ValueError(message)

    info = load(app)
    extension = app / "PlugIns" / "PlaybackActivity.appex"
    require(extension.is_dir(), "PlaybackActivity.appex is missing from PlugIns")
    widget = load(extension)
    require(info.get("NSSupportsLiveActivities") is True, "App must enable NSSupportsLiveActivities")
    schemes = [scheme for entry in info.get("CFBundleURLTypes", []) for scheme in entry.get("CFBundleURLSchemes", [])]
    require("lxymusic" in schemes, "App must register lxymusic URL scheme")
    bundle_id = info.get("CFBundleIdentifier", "")
    require(bool(bundle_id) and "$(" not in bundle_id, "App bundle identifier is unresolved")
    require(widget.get("CFBundleIdentifier") == bundle_id + ".PlaybackActivity", "App / extension bundle identifiers do not match")
    require(widget.get("NSExtension", {}).get("NSExtensionPointIdentifier") == "com.apple.widgetkit-extension", "Extension must be a WidgetKit extension")
    require(widget.get("CFBundlePackageType") == "XPC!", "Invalid extension package type")
    for key in ("CFBundleShortVersionString", "CFBundleVersion"):
        require(bool(info.get(key)) and info[key] == widget.get(key), "App / extension version mismatch: " + key)
    require(widget.get("MinimumOSVersion") == "16.2", "Extension minimum iOS must be 16.2")
    for bundle, values in ((app, info), (extension, widget)):
        executable = values.get("CFBundleExecutable", "")
        require(bool(executable) and Path(executable).name == executable, "Invalid executable name")
        binary = bundle / executable
        require(binary.is_file() and binary.stat().st_size > 0, "Missing executable: " + str(binary))
        with binary.open("rb") as source:
            require(source.read(4) in (b"\xcf\xfa\xed\xfe", b"\xfe\xed\xfa\xcf", b"\xca\xfe\xba\xbe", b"\xbe\xba\xfe\xca", b"\xca\xfe\xba\xbf"), "Executable is not Mach-O: " + str(binary))
    print("Playback bundle verified: " + bundle_id + " + " + widget["CFBundleIdentifier"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=Path)
    args = parser.parse_args()
    try:
        verify(args.app)
    except (OSError, ValueError, plistlib.InvalidFileException) as error:
        parser.exit(1, "Playback bundle verification failed: " + str(error) + "\n")
