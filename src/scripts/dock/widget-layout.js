export const widgetIdAttribute = 'data-widget-drop-item-id';
export const widgetLayoutSelector = `.layout[${widgetIdAttribute}]`;
export const fixedLayoutAttribute = 'data-ml-dock-layout';
export const layoutPlaceholderAttribute = 'data-ml-dock-layout-placeholder';

export function hasLayoutOwner(wrapper, owners) {
  if (owners.size === 0) {
    return false;
  }

  for (let ancestor = wrapper.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (owners.has(ancestor)) {
      return true;
    }
  }

  return false;
}

export function readPlaceholderStyles(style, rect) {
  return {
    display: style.display,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
    margin: [style.marginTop, style.marginRight, style.marginBottom, style.marginLeft].join(' '),
    flex: style.flex,
    order: style.order,
    'align-self': style.alignSelf,
    'justify-self': style.justifySelf,
    'grid-area': style.gridArea,
  };
}
