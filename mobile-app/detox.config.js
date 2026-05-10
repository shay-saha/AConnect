module.exports = {
    testRunner: {
        args: {
            config: 'e2e/jest.config.js',
        },
    },

    apps: {
        'android.debug': {
            type: 'android.apk',
            binaryPath: 'android/app/build/outputs/apk/debug/app-debug.apk',
            testBinaryPath: 'android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk',
            build: 'cd android && ./gradlew assembleDebug assembleAndroidTest -DtestBuildType=debug -PreactNativeArchitectures=arm64-v8a',
        },
    },

    devices: {
        'emulator': {
            type: 'android.emulator',
            device: {
                avdName: process.env.ANDROID_AVD_NAME || 'Medium_Phone',
            },
        },
    },

    configurations: {
        'android.emu.debug': {
            device: 'emulator',
            app: 'android.debug',
        },
    },
};
