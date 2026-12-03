/* eslint-disable import/extensions */
/* eslint-disable import/no-extraneous-dependencies */
import path from 'path';
import MiniCssExtractPlugin from 'mini-css-extract-plugin';
import RemoveEmptyScriptsPlugin from 'webpack-remove-empty-scripts';
import fileDirName from './file-dir-name.js';

const { __dirname } = fileDirName(import.meta);

export default {
  entry: {
    'core-css': {
      import: path.resolve(__dirname, '../src/styles/core-css.scss')
    },
    'layout-dock': {
      import: [
        path.resolve(__dirname, '../src/styles/layout-dock.scss'),
        path.resolve(__dirname, '../src/scripts/layout-dock.js')
      ],
      filename: 'scripts/[name].js'
    },
    'my-layout': {
      import: path.resolve(__dirname, '../src/scripts/my-layout.js'),
      filename: 'scripts/[name].js'
    }
  },
  module: {
    rules: [
      {
        test: /\.(sa|sc|c)ss$/,
        use: [MiniCssExtractPlugin.loader, 'css-loader', 'sass-loader'],
      }
    ],
  },
  plugins: [
    new RemoveEmptyScriptsPlugin(),
    new MiniCssExtractPlugin({
      filename: 'styles/[name].css'
    })
  ]
};
