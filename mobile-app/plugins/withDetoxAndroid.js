const fs = require('fs');
const path = require('path');
const {
  AndroidConfig,
  WarningAggregator,
  createRunOncePlugin,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withProjectBuildGradle,
} = require('expo/config-plugins');
const { mergeContents } = require('@expo/config-plugins/build/utils/generateCode');

const DETOX_REPO_TAG = 'detox-android-repo';
const DETOX_DEFAULT_CONFIG_TAG = 'detox-android-default-config';
const DETOX_DEPENDENCIES_TAG = 'detox-android-dependencies';
const DETOX_MAVEN_REPO_PATH = '$rootDir/../node_modules/detox/Detox-android';

function mergeGroovySection(src, { tag, anchor, offset, newSrc }) {
  if (src.includes(newSrc.trim())) {
    return src;
  }

  return mergeContents({
    src,
    newSrc,
    tag,
    anchor,
    offset,
    comment: '//',
  }).contents;
}

function withDetoxProjectBuildGradle(config) {
  return withProjectBuildGradle(config, (config) => {
    if (config.modResults.language !== 'groovy') {
      WarningAggregator.addWarningAndroid(
        'withDetoxAndroid',
        'Cannot automatically add the Detox Android Maven repository because android/build.gradle is not groovy.'
      );
      return config;
    }

    const repoLine = `    maven { url("${DETOX_MAVEN_REPO_PATH}") }`;

    config.modResults.contents = mergeGroovySection(config.modResults.contents, {
      tag: DETOX_REPO_TAG,
      anchor: /^\s*allprojects\s*\{$/m,
      offset: 2,
      newSrc: repoLine,
    });

    return config;
  });
}

function withDetoxAppBuildGradle(config) {
  return withAppBuildGradle(config, (config) => {
    if (config.modResults.language !== 'groovy') {
      WarningAggregator.addWarningAndroid(
        'withDetoxAndroid',
        'Cannot automatically add Detox Android build settings because android/app/build.gradle is not groovy.'
      );
      return config;
    }

    let contents = config.modResults.contents;

    contents = mergeGroovySection(contents, {
      tag: DETOX_DEFAULT_CONFIG_TAG,
      anchor: /^\s*defaultConfig\s*\{$/m,
      offset: 1,
      newSrc: [
        `        testBuildType System.getProperty('testBuildType', 'debug')`,
        `        testInstrumentationRunner 'androidx.test.runner.AndroidJUnitRunner'`,
      ].join('\n'),
    });

    contents = mergeGroovySection(contents, {
      tag: DETOX_DEPENDENCIES_TAG,
      anchor: /^\s*dependencies\s*\{$/m,
      offset: 1,
      newSrc: `    androidTestImplementation('com.wix:detox:+')`,
    });

    config.modResults.contents = contents;
    return config;
  });
}

function withDetoxAndroidManifest(config) {
  return withAndroidManifest(config, (config) => {
    const mainApplication = AndroidConfig.Manifest.getMainApplicationOrThrow(config.modResults);

    mainApplication.$['android:networkSecurityConfig'] = '@xml/network_security_config';

    return config;
  });
}

async function writeDetoxSupportFilesAsync(platformProjectRoot, packageName) {
  const androidTestDir = path.join(
    platformProjectRoot,
    'app',
    'src',
    'androidTest',
    'java',
    ...packageName.split('.')
  );
  await fs.promises.mkdir(androidTestDir, { recursive: true });

  const detoxTestPath = path.join(androidTestDir, 'DetoxTest.java');
  const detoxTestContents = `package ${packageName};

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.filters.LargeTest;
import androidx.test.rule.ActivityTestRule;

import com.wix.detox.Detox;
import com.wix.detox.config.DetoxConfig;

import org.junit.Rule;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
@LargeTest
public class DetoxTest {
    @Rule
    public ActivityTestRule<MainActivity> activityRule = new ActivityTestRule<>(MainActivity.class, false, false);

    @Test
    public void runDetoxTests() {
        DetoxConfig detoxConfig = new DetoxConfig();
        detoxConfig.idlePolicyConfig.masterTimeoutSec = 90;
        detoxConfig.rnContextLoadTimeoutSec = 180;

        Detox.runTests(activityRule, detoxConfig);
    }
}
`;
  await fs.promises.writeFile(detoxTestPath, detoxTestContents);

  const networkConfigDir = path.join(platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
  await fs.promises.mkdir(networkConfigDir, { recursive: true });

  const networkSecurityConfigPath = path.join(networkConfigDir, 'network_security_config.xml');
  const networkSecurityConfigContents = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <base-config cleartextTrafficPermitted="true" />
</network-security-config>
`;
  await fs.promises.writeFile(networkSecurityConfigPath, networkSecurityConfigContents);
}

async function patchMainActivityAsync(platformProjectRoot, packageName) {
  const mainActivityPath = path.join(
    platformProjectRoot,
    'app',
    'src',
    'main',
    'java',
    ...packageName.split('.'),
    'MainActivity.kt'
  );

  let contents = await fs.promises.readFile(mainActivityPath, 'utf8');

  if (!contents.includes('import android.content.Context')) {
    contents = contents.replace(
      "package " + packageName + "\n\n",
      "package " + packageName + "\n\nimport android.content.Context\n"
    );
  }

  if (!contents.includes('import org.json.JSONObject')) {
    contents = contents.replace(
      'import expo.modules.ReactActivityDelegateWrapper\n',
      'import expo.modules.ReactActivityDelegateWrapper\nimport org.json.JSONObject\n'
    );
  }

  if (!contents.includes('seedDetoxLauncherUrl()')) {
    contents = contents.replace(
      '  override fun onCreate(savedInstanceState: Bundle?) {\n',
      '  override fun onCreate(savedInstanceState: Bundle?) {\n    seedDetoxLauncherUrl()\n'
    );
  }

  if (!contents.includes('private fun seedDetoxLauncherUrl()')) {
    contents = contents.replace(
      '  /**\n   * Returns the name of the main component registered from JavaScript. This is used to schedule\n',
      `  private fun seedDetoxLauncherUrl() {
    val expoUrl = intent?.getBundleExtra("launchArgs")?.getString("detoxExpoUrl") ?: return

    applicationContext
      .getSharedPreferences("expo.modules.devlauncher.recentyopenedapps", Context.MODE_PRIVATE)
      .edit()
      .clear()
      .putString(
        expoUrl,
        JSONObject()
          .put("timestamp", System.currentTimeMillis())
          .put("url", expoUrl)
          .toString()
      )
      .commit()

    applicationContext
      .getSharedPreferences("expo.modules.devmenu.sharedpreferences", Context.MODE_PRIVATE)
      .edit()
      .putBoolean("isOnboardingFinished", true)
      .commit()
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule\n`
    );
  }

  await fs.promises.writeFile(mainActivityPath, contents);
}

function withDetoxSupportFiles(config) {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const packageName = config.android?.package;

      if (!packageName) {
        throw new Error('withDetoxAndroid requires expo.android.package to be set.');
      }

      await writeDetoxSupportFilesAsync(config.modRequest.platformProjectRoot, packageName);
      await patchMainActivityAsync(config.modRequest.platformProjectRoot, packageName);
      return config;
    },
  ]);
}

function withDetoxAndroid(config) {
  config = withDetoxProjectBuildGradle(config);
  config = withDetoxAppBuildGradle(config);
  config = withDetoxAndroidManifest(config);
  config = withDetoxSupportFiles(config);
  return config;
}

module.exports = createRunOncePlugin(withDetoxAndroid, 'withDetoxAndroid', '1.0.0');
