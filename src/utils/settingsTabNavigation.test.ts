import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript/ast';
import { API } from 'typescript/sync';
import {
  closeSettingsModal,
  createSettingsTabNavigation,
  goBackSettingsTab,
  selectSettingsTab,
} from './settingsTabNavigation';

test('Settings back returns to the previously selected tab without closing the modal', () => {
  let navigation = createSettingsTabNavigation('appearance');

  navigation = selectSettingsTab(navigation, 'tools');
  assert.equal(navigation.activeTab, 'tools');

  navigation = goBackSettingsTab(navigation);
  assert.equal(navigation.activeTab, 'appearance');

  // With no earlier tab in history, another back remains in Settings.
  navigation = goBackSettingsTab(navigation);
  assert.equal(navigation.activeTab, 'appearance');
});

test('the explicit Settings close action invokes the close callback', () => {
  let closeRequested = false;

  closeSettingsModal(() => {
    closeRequested = true;
  });

  assert.equal(closeRequested, true);
});

const appearanceModalPath = fileURLToPath(
  new URL('../components/AppearanceModal.tsx', import.meta.url)
);

function walkAst(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  node.forEachChild((child) => walkAst(child, visit));
}

function getButtonAttributes(button: ts.Node): readonly ts.Node[] | undefined {
  if (ts.isJsxElement(button)) {
    return button.openingElement.attributes.properties;
  }
  if (ts.isJsxSelfClosingElement(button)) {
    return button.attributes.properties;
  }
  return undefined;
}

function findButton(
  sourceFile: ts.SourceFile,
  matches: (attributes: readonly ts.Node[]) => boolean
): ts.Node | undefined {
  let result: ts.Node | undefined;
  walkAst(sourceFile, (node) => {
    if (result || (!ts.isJsxElement(node) && !ts.isJsxSelfClosingElement(node))) return;
    const openingElement = ts.isJsxElement(node) ? node.openingElement : node;
    if (!ts.isIdentifier(openingElement.tagName) || openingElement.tagName.text !== 'button') return;
    const attributes = getButtonAttributes(node);
    if (attributes && matches(attributes)) result = node;
  });
  return result;
}

function findAttribute(attributes: readonly ts.Node[], name: string): ts.JsxAttribute | undefined {
  return attributes.find(
    (attribute): attribute is ts.JsxAttribute =>
      ts.isJsxAttribute(attribute) && ts.isIdentifier(attribute.name) && attribute.name.text === name
  );
}

function getExpression(attribute: ts.JsxAttribute | undefined): ts.Node | undefined {
  if (!attribute || !attribute.initializer || !ts.isJsxExpression(attribute.initializer)) return undefined;
  return attribute.initializer.expression;
}

function containsIdentifier(node: ts.Node, name: string): boolean {
  let found = false;
  walkAst(node, (child) => {
    if (ts.isIdentifier(child) && child.text === name) found = true;
  });
  return found;
}

function callsFunctionWithArgument(node: ts.Node, functionName: string, argumentName: string): boolean {
  let found = false;
  walkAst(node, (child) => {
    if (
      ts.isCallExpression(child) &&
      ts.isIdentifier(child.expression) &&
      child.expression.text === functionName &&
      child.arguments.length === 1 &&
      ts.isIdentifier(child.arguments[0]) &&
      child.arguments[0].text === argumentName
    ) {
      found = true;
    }
  });
  return found;
}

function passesUpdaterCallingFunction(
  node: ts.Node,
  setterName: string,
  updaterFunctionName: string
): boolean {
  let found = false;
  walkAst(node, (child) => {
    if (
      !ts.isCallExpression(child) ||
      !ts.isIdentifier(child.expression) ||
      child.expression.text !== setterName ||
      child.arguments.length !== 1 ||
      !ts.isArrowFunction(child.arguments[0]) ||
      child.arguments[0].parameters.length !== 1
    ) {
      return;
    }

    const updater = child.arguments[0];
    const parameterName = updater.parameters[0].name;
    if (
      ts.isIdentifier(parameterName) &&
      callsFunctionWithArgument(updater.body, updaterFunctionName, parameterName.text)
    ) {
      found = true;
    }
  });
  return found;
}

test('the Settings back button is wired to tab history and not modal closure', () => {
  const sourceText = readFileSync(appearanceModalPath, 'utf8');
  const api = new API();
  const sourceLease = api.createSourceFile(appearanceModalPath, sourceText);

  try {
    const sourceFile = sourceLease.sourceFile;
    const backButton = findButton(sourceFile, (attributes) => {
      const testId = findAttribute(attributes, 'data-testid')?.initializer;
      return testId !== undefined && ts.isStringLiteral(testId) && testId.text === 'settings-back-btn';
    });

    assert.ok(backButton, 'expected a button with data-testid="settings-back-btn"');
    const attributes = getButtonAttributes(backButton)!;
    const onClick = getExpression(findAttribute(attributes, 'onClick'));

    assert.ok(onClick, 'expected the back button to define an onClick handler');
    assert.equal(
      passesUpdaterCallingFunction(onClick, 'setTabNavigation', 'goBackSettingsTab'),
      true,
      'the back button must pass a state updater that invokes the settings tab-history adapter'
    );
    assert.equal(
      containsIdentifier(onClick, 'onClose'),
      false,
      'the back button handler must not reference the modal close callback'
    );
    assert.equal(
      containsIdentifier(onClick, 'closeSettingsModal'),
      false,
      'the back button handler must not invoke the modal-close adapter'
    );
  } finally {
    sourceLease.dispose();
  }
});

test('the explicit Settings close button is wired to onClose', () => {
  const sourceText = readFileSync(appearanceModalPath, 'utf8');
  const api = new API();
  const sourceLease = api.createSourceFile(appearanceModalPath, sourceText);

  try {
    const sourceFile = sourceLease.sourceFile;
    const closeButton = findButton(sourceFile, (attributes) => {
      const ariaLabel = getExpression(findAttribute(attributes, 'aria-label'));
      return Boolean(
        ariaLabel &&
          containsIdentifier(ariaLabel, 'isEn') &&
          ariaLabel.getText(sourceFile).includes('Close settings')
      );
    });

    assert.ok(closeButton, 'expected the explicit Close settings button');
    const attributes = getButtonAttributes(closeButton)!;
    const onClick = getExpression(findAttribute(attributes, 'onClick'));

    assert.ok(onClick, 'expected the close button to define an onClick handler');
    assert.equal(
      callsFunctionWithArgument(onClick, 'closeSettingsModal', 'onClose'),
      true,
      'the explicit close button must invoke closeSettingsModal(onClose)'
    );
  } finally {
    sourceLease.dispose();
  }
});
