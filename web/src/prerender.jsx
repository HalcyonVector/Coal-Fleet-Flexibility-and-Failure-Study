import { renderToString } from 'react-dom/server';
import App from './App.jsx';

export const render = (site, cells) => renderToString(<App site={site} cells={cells} />);
