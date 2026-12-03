/**
 * Runs the unit tests inside of a real electron app.
 * The tests run in the renderer process and use the electron IPC storage,
 * the main process exposes the actual storage, see ./main.mjs
 *
 * Usage: npm run test:electron
 */
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootPath = path.join(__dirname, '../../');
const bundleFolder = path.join(rootPath, 'test_tmp', 'electron');

/**
 * The renderer process has no node integration, same as a browser.
 * So the tests are bundled with the same webpack config that is used for the karma browser tests.
 */
async function bundleTests() {
    const webpack = require('webpack');
    const webpackConfig = require('../../config/karma.webpack.conf.cjs');
    const compiler = webpack(Object.assign({}, webpackConfig, {
        mode: 'development',
        devtool: 'inline-source-map',
        entry: path.join(rootPath, 'test_tmp', 'unit.test.js'),
        output: {
            path: bundleFolder,
            filename: 'unit.test.bundle.js',
            devtoolModuleFilenameTemplate: '[absolute-resource-path]'
        },
        module: {
            rules: [
                {
                    test: /\.js$/,
                    include: [
                        path.join(rootPath, 'test_tmp'),
                        path.join(rootPath, 'dist')
                    ],
                    enforce: 'pre',
                    use: ['source-map-loader']
                }
            ]
        }
    }));
    const stats = await new Promise((res, rej) => {
        compiler.run((err, result) => err ? rej(err) : res(result));
    });
    await new Promise(res => compiler.close(res));
    if (stats.hasErrors()) {
        console.error(stats.toString({ colors: true, all: false, errors: true }));
        process.exit(1);
    }
}

async function run() {
    console.log('# bundling the tests for the electron renderer..');
    await bundleTests();

    console.log('# starting electron..');
    // required from node, the electron package exports the path to the binary
    const electronBinary = require('electron');
    const args = [path.join(__dirname, 'main.mjs')];
    if (process.platform === 'linux') {
        /**
         * The chromium sandbox does not work in most CI containers
         * and never when running as root.
         */
        args.push('--no-sandbox');
    }
    const child = spawn(electronBinary, args, {
        stdio: 'inherit',
        env: Object.assign({}, process.env, {
            ELECTRON_DISABLE_SECURITY_WARNINGS: 'true'
        })
    });
    child.on('exit', (code, signal) => {
        if (signal) {
            console.error('# electron was killed with signal ' + signal);
        }
        process.exit(code === null ? 1 : code);
    });
}
run();
