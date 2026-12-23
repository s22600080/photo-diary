#!/bin/sh
# 폰 두 대의 동기화를 PC에서 시험한다. 필요: JDK, node, libandroid-json-org-java, libxerial-sqlite-jdbc-java, libxerial-sqlite-jdbc-jni, libslf4j-java
set -e
cd "$(dirname "$0")"
L=/usr/share/java/json-android.jar:/usr/share/java/sqlite-jdbc.jar:/usr/share/java/slf4j-api.jar:/usr/share/java/slf4j-nop.jar
rm -rf out-test; mkdir -p out-test/db
S=src/com/mydiary/photolog
javac -nowarn -encoding UTF-8 -cp $L -d out-test $(find test -name '*.java') $S/Drive.java $S/SyncCore.java $S/Store.java $S/Entry.java
node ../test/fake-drive.mjs 8790 & F=$!
trap 'kill $F' EXIT
sleep 1
java -Djava.library.path=/usr/lib/x86_64-linux-gnu/jni:/usr/lib/jni -Dstdout.encoding=UTF-8 -Dhttp.proxyHost= -cp $L:out-test com.mydiary.photolog.SyncTest out-test/db
