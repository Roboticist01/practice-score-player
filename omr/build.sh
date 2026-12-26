#!/bin/sh
# Rebuilds omr/jars from the official Audiveris release and the source in omr/pages and omr/patch.
# Needs curl, sha256sum, dpkg-deb, zip and Java 17 or later.
set -eu
cd "$(dirname "$0")"
V=5.11.0
ECJ=3.47.0
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT
curl -fsSL --retry 5 --retry-all-errors -o "$T/a.deb" "https://github.com/Audiveris/audiveris/releases/download/$V/Audiveris-$V-ubuntu24.04-x86_64.deb"
echo "f20113aaa33b3149ec8d6a09b2a7963360e65fafd92d69389987a85bbc3ec7a3  $T/a.deb" | sha256sum -c
dpkg-deb -x "$T/a.deb" "$T/x"
J="org/eclipse/jdt/ecj/$ECJ/ecj-$ECJ.jar"
curl -fsSL -o "$T/ecj.jar" "https://repo1.maven.org/maven2/$J" ||
  curl -fsSL --retry 5 --retry-all-errors -o "$T/ecj.jar" "https://maven-central.storage-download.googleapis.com/maven2/$J"
echo "3f3b20eb897228435ed74d7f15de7a2ca637af3156a46e1000a61230bde70562  $T/ecj.jar" | sha256sum -c
CP=$(ls "$T"/x/opt/audiveris/lib/app/*.jar | tr '\n' ':')
java -jar "$T/ecj.jar" --release 21 -proc:none -nowarn -cp "$CP" -d "$T/pages" pages
java -jar "$T/ecj.jar" --release 21 -proc:none -nowarn -cp "$T/pages:$CP" -d "$T/out" patch
mkdir -p jars
(cd "$T/out" && zip -qrX patch.jar .)
cp "$T/out/patch.jar" jars/patch.jar
# The part shared with server/server.py: PageReader, and faster versions of a few classes
(cd "$T/pages" && zip -qrX pages.jar .)
cp "$T/pages/pages.jar" jars/pages.jar
# Everything but the native libraries and what only the desktop window uses.
for j in "$T"/x/opt/audiveris/lib/app/*.jar; do
  case $(basename "$j") in
    leptonica-*|tesseract-*|javacpp-*|itextpdf-*|github-api-*|jackson-*|jfreechart-*|commonmark-*|jgoodies-*) ;;
    *) cp "$j" jars/ ;;
  esac
done
(cd jars && ls *.jar | grep -vx -e patch.jar -e pages.jar | sed 's/.*/  "&",/' | { echo '// Written by build.sh'; echo 'self.OMR_JARS = ['; echo '  "patch.jar",'; echo '  "pages.jar",'; cat; echo '];'; }) > jars.js
curl -fsSL --retry 5 --retry-all-errors -o LICENSE "https://raw.githubusercontent.com/Audiveris/audiveris/$V/LICENSE"
echo "Built $(du -sh jars | cut -f1) in omr/jars"
